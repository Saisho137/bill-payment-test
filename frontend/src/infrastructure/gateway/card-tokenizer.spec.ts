/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { compactDecrypt, exportSPKI, generateKeyPair } from 'jose';

import { TokenizationError } from '@/domain/card/card-tokenizer';

import { GatewayCardTokenizer, normalizePem } from './card-tokenizer';

const CARD = {
  number: '4242 4242 4242 4242',
  cvc: '123',
  expMonth: '12',
  expYear: '29',
  holder: ' Ana Perez '
};
const KEY_URL = 'http://localhost/api/v1/payment-gateway/tokenization-key';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const tokenResponse = (brand = 'VISA') =>
  json({ status: 'CREATED', data: { id: 'tok_test_1', brand, last_four: '4242' } }, 201);

async function keyPair() {
  const { publicKey, privateKey } = await generateKeyPair('RSA-OAEP-256', { extractable: true });
  // The gateway sends the PEM on a single line with spaces
  const pem = (await exportSPKI(publicKey)).replace(/\n/g, ' ');
  return { pem, privateKey };
}

const setup = (...responses: Array<Response | Error>) => {
  const fetchMock = jest.fn<typeof fetch>();
  for (const response of responses) {
    if (response instanceof Response) {
      fetchMock.mockResolvedValueOnce(response);
    } else {
      fetchMock.mockRejectedValueOnce(response);
    }
  }
  return {
    tokenizer: new GatewayCardTokenizer('https://gateway.test/v1', 'pub_test', KEY_URL, fetchMock),
    fetchMock
  };
};

const bodyOf = (fetchMock: jest.Mock<typeof fetch>, call: number) =>
  JSON.parse((fetchMock.mock.calls[call]?.[1] as RequestInit).body as string) as Record<
    string,
    string
  >;

describe('GatewayCardTokenizer', () => {
  it('encrypts the card (JWE) with the relayed key and returns only the token', async () => {
    const { pem, privateKey } = await keyPair();
    const { tokenizer, fetchMock } = setup(json({ publicKey: pem }), tokenResponse());

    expect(await tokenizer.tokenize(CARD)).toEqual({
      token: 'tok_test_1',
      brand: 'VISA',
      lastFour: '4242'
    });

    expect(fetchMock.mock.calls[0]?.[0]).toBe(KEY_URL);
    const [url, init] = fetchMock.mock.calls[1] ?? [];
    expect(url).toBe('https://gateway.test/v1/tokens/cards');
    expect((init as RequestInit).headers).toMatchObject({ Authorization: 'Bearer pub_test' });
    const { payload } = bodyOf(fetchMock, 1);
    const { plaintext, protectedHeader } = await compactDecrypt(payload ?? '', privateKey);
    expect(protectedHeader).toMatchObject({ alg: 'RSA-OAEP-256', enc: 'A256GCM' });
    expect(JSON.parse(new TextDecoder().decode(plaintext))).toEqual({
      number: '4242424242424242',
      cvc: '123',
      exp_month: '12',
      exp_year: '29',
      card_holder: 'Ana Perez'
    });
  });

  it('reuses the encryption key between cards', async () => {
    const { pem } = await keyPair();
    const { tokenizer, fetchMock } = setup(
      json({ publicKey: pem }),
      tokenResponse(),
      tokenResponse()
    );

    await tokenizer.tokenize(CARD);
    await tokenizer.tokenize(CARD);

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('falls back to the plain body when the key is unavailable, and retries the key next time', async () => {
    const { pem } = await keyPair();
    const { tokenizer, fetchMock } = setup(
      json({}, 503),
      tokenResponse(),
      json({ publicKey: pem }),
      tokenResponse()
    );

    await tokenizer.tokenize(CARD);
    expect(bodyOf(fetchMock, 1)).toMatchObject({
      number: '4242424242424242',
      card_holder: 'Ana Perez'
    });

    await tokenizer.tokenize(CARD);
    expect(bodyOf(fetchMock, 3)).toHaveProperty('payload');
  });

  it.each([
    ['number', 'cardNumber', 'Revisa el número de la tarjeta.'],
    ['cvc', 'cardCvc', 'Revisa el código de seguridad.'],
    ['exp_year', 'cardExpiry', 'Revisa la fecha de vencimiento.'],
    ['card_holder', 'cardHolder', 'Revisa el nombre en la tarjeta.']
  ])(
    'points a gateway validation error on %s at its form field, with our own copy',
    async (key, field, message) => {
      const { tokenizer } = setup(
        json({}, 500),
        json(
          {
            error: {
              type: 'INPUT_VALIDATION_ERROR',
              messages: { [key]: ['Raw gateway message that must not reach the customer'] }
            }
          },
          422
        )
      );

      const error = await tokenizer.tokenize(CARD).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(TokenizationError);
      expect(error).toMatchObject({ message, field });
    }
  );

  it('uses the generic message for unknown validation keys', async () => {
    const { tokenizer } = setup(
      json({}, 500),
      json({ error: { messages: { something_else: ['Raw message'] } } }, 422)
    );

    const error = await tokenizer.tokenize(CARD).catch((caught: unknown) => caught);

    expect(error).toMatchObject({
      message: expect.stringContaining('No pudimos validar'),
      field: undefined
    });
  });

  it('uses a generic message for other failures', async () => {
    const { tokenizer } = setup(json({}, 500), new Response('nope', { status: 500 }));

    await expect(tokenizer.tokenize(CARD)).rejects.toThrow('No pudimos validar tu tarjeta');
  });

  it('reports a network failure', async () => {
    const { tokenizer } = setup(json({}, 500), new Error('offline'));

    await expect(tokenizer.tokenize(CARD)).rejects.toThrow('Revisa tu conexión');
  });

  it('rejects a token whose brand does not match the number', async () => {
    const { tokenizer } = setup(json({}, 500), tokenResponse('MASTERCARD'));

    await expect(tokenizer.tokenize(CARD)).rejects.toMatchObject({ field: 'cardNumber' });
  });

  it('rebuilds a PEM with proper line breaks', () => {
    const pem = normalizePem(
      '-----BEGIN PUBLIC KEY----- ' + 'A'.repeat(70) + ' -----END PUBLIC KEY-----'
    );

    expect(pem.split('\n')).toEqual([
      '-----BEGIN PUBLIC KEY-----',
      'A'.repeat(64),
      'A'.repeat(6),
      '-----END PUBLIC KEY-----'
    ]);
    expect(normalizePem('')).toBe('-----BEGIN PUBLIC KEY-----\n\n-----END PUBLIC KEY-----');
  });

  it('uses the global fetch by default', () => {
    expect(new GatewayCardTokenizer('https://gateway.test', 'pub', KEY_URL)).toBeInstanceOf(
      GatewayCardTokenizer
    );
  });
});
