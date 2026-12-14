import { type FormEvent, useEffect, useRef, useState } from 'react';

import { formatExpiry } from '@/domain/card/card-expiry';
import { detectBrand, formatCardNumber, maxCardLength } from '@/domain/card/card-number';
import type {
  CheckoutDetailsForm as Form,
  CustomerDetails,
  DeliveryDetails,
  FieldErrors
} from '@/domain/checkout/checkout-details';
import {
  INSTALLMENT_OPTIONS,
  LEGAL_ID_TYPES,
  type LegalIdType,
  REGIONS
} from '@/domain/checkout/colombia';
import { Button } from '@/shared/ui/atoms/Button';
import { Icon } from '@/shared/ui/atoms/Icon';
import { Alert } from '@/shared/ui/molecules/Alert';
import { SelectField } from '@/shared/ui/molecules/SelectField';
import { TextField } from '@/shared/ui/molecules/TextField';

import { CardBrandLogo } from '../../molecules/CardBrandLogo';

import styles from './CheckoutDetailsForm.module.css';

export interface CheckoutDetailsFormProps {
  readonly initialCustomer: CustomerDetails | null;
  readonly initialDelivery: DeliveryDetails | null;
  readonly initialHolder?: string;
  readonly initialInstallments?: number;
  readonly submitting: boolean;
  readonly errors: FieldErrors;
  readonly formError: string | null;
  readonly onSubmit: (form: Form) => void;
}

const EMPTY_CUSTOMER: CustomerDetails = {
  email: '',
  fullName: '',
  phone: '',
  legalIdType: 'CC',
  legalId: ''
};
const EMPTY_DELIVERY: DeliveryDetails = { addressLine: '', city: '', region: '', postalCode: '' };

/** Step 2: customer, delivery and card in one form, validated before anything is sent */
export function CheckoutDetailsForm({
  initialCustomer,
  initialDelivery,
  initialHolder = '',
  initialInstallments = 1,
  submitting,
  errors,
  formError,
  onSubmit
}: CheckoutDetailsFormProps) {
  const [customer, setCustomer] = useState<CustomerDetails>(initialCustomer ?? EMPTY_CUSTOMER);
  const [delivery, setDelivery] = useState<DeliveryDetails>(initialDelivery ?? EMPTY_DELIVERY);
  const [cardNumber, setCardNumber] = useState('');
  const [holder, setHolder] = useState(initialHolder);
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [installments, setInstallments] = useState(initialInstallments);
  const brand = detectBrand(cardNumber);
  const formRef = useRef<HTMLFormElement>(null);

  // Every submit result is a new object: after a failed one, take the user to the first
  // problem instead of leaving focus on the button (the message may be far up the dialog)
  useEffect(() => {
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [errors]);

  // Errors belong to the last submit: once a field is edited its stale message is hidden
  const [edited, setEdited] = useState<{ source: FieldErrors; fields: ReadonlySet<string> }>({
    source: errors,
    fields: new Set()
  });
  if (edited.source !== errors) {
    setEdited({ source: errors, fields: new Set() });
  }
  const errorFor = (field: string): string | undefined =>
    edited.source === errors && edited.fields.has(field) ? undefined : errors[field];
  const touch = (field: string) =>
    setEdited((current) =>
      current.fields.has(field)
        ? current
        : { source: current.source, fields: new Set(current.fields).add(field) }
    );

  const updateCustomer = (field: keyof CustomerDetails) => (value: string) =>
    setCustomer((current) => ({ ...current, [field]: value }));
  const updateDelivery = (field: keyof DeliveryDetails) => (value: string) =>
    setDelivery((current) => ({ ...current, [field]: value }));

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit({
      customer,
      delivery,
      card: { number: cardNumber, holder, expiry, cvc, installments }
    });
  };

  return (
    <form
      ref={formRef}
      className={styles.form}
      noValidate
      onSubmit={handleSubmit}
      aria-busy={submitting}
    >
      <fieldset className={styles.section}>
        <legend className={styles.legend}>Tus datos</legend>
        <TextField
          label='Correo electrónico'
          type='email'
          autoComplete='email'
          inputMode='email'
          value={customer.email}
          onChange={(event) => {
            touch('email');
            updateCustomer('email')(event.target.value);
          }}
          error={errorFor('email')}
        />
        <TextField
          label='Nombre completo'
          autoComplete='name'
          value={customer.fullName}
          onChange={(event) => {
            touch('fullName');
            updateCustomer('fullName')(event.target.value);
          }}
          error={errorFor('fullName')}
        />
        <TextField
          label='Celular'
          type='tel'
          autoComplete='tel-national'
          inputMode='tel'
          placeholder='300 123 4567'
          value={customer.phone}
          onChange={(event) => {
            touch('phone');
            updateCustomer('phone')(event.target.value);
          }}
          error={errorFor('phone')}
        />
        <div className={styles.row}>
          <SelectField
            label='Tipo de documento'
            options={LEGAL_ID_TYPES}
            value={customer.legalIdType}
            onChange={(event) =>
              setCustomer((current) => ({
                ...current,
                legalIdType: event.target.value as LegalIdType
              }))
            }
          />
          <TextField
            label='Número de documento'
            autoComplete='off'
            value={customer.legalId}
            onChange={(event) => {
              touch('legalId');
              updateCustomer('legalId')(event.target.value);
            }}
            error={errorFor('legalId')}
          />
        </div>
      </fieldset>

      <fieldset className={styles.section}>
        <legend className={styles.legend}>Entrega</legend>
        <TextField
          label='Dirección'
          autoComplete='street-address'
          placeholder='Calle 10 # 43-12, apto 501'
          value={delivery.addressLine}
          onChange={(event) => {
            touch('addressLine');
            updateDelivery('addressLine')(event.target.value);
          }}
          error={errorFor('addressLine')}
        />
        <div className={styles.row}>
          <TextField
            label='Ciudad'
            autoComplete='address-level2'
            value={delivery.city}
            onChange={(event) => {
              touch('city');
              updateDelivery('city')(event.target.value);
            }}
            error={errorFor('city')}
          />
          <SelectField
            label='Departamento'
            autoComplete='address-level1'
            placeholder='Elige uno'
            options={REGIONS.map((region) => ({ value: region, label: region }))}
            value={delivery.region}
            onChange={(event) => {
              touch('region');
              updateDelivery('region')(event.target.value);
            }}
            error={errorFor('region')}
          />
        </div>
        <TextField
          label='Código postal (opcional)'
          autoComplete='postal-code'
          inputMode='numeric'
          maxLength={6}
          value={delivery.postalCode}
          onChange={(event) => {
            touch('postalCode');
            updateDelivery('postalCode')(event.target.value);
          }}
          error={errorFor('postalCode')}
        />
      </fieldset>

      <fieldset className={styles.section}>
        <legend className={styles.legend}>Tarjeta de crédito</legend>
        <TextField
          label='Número de la tarjeta'
          autoComplete='cc-number'
          inputMode='numeric'
          placeholder='1234 5678 9012 3456'
          hint='Aceptamos Visa y Mastercard'
          maxLength={maxCardLength(brand) + 4}
          value={cardNumber}
          onChange={(event) => {
            touch('cardNumber');
            setCardNumber(formatCardNumber(event.target.value));
          }}
          error={errorFor('cardNumber')}
          adornment={brand ? <CardBrandLogo brand={brand} /> : null}
        />
        <TextField
          label='Nombre en la tarjeta'
          autoComplete='cc-name'
          value={holder}
          onChange={(event) => {
            touch('cardHolder');
            setHolder(event.target.value);
          }}
          error={errorFor('cardHolder')}
        />
        <div className={styles.row}>
          <TextField
            label='Vencimiento'
            autoComplete='cc-exp'
            inputMode='numeric'
            placeholder='MM/AA'
            maxLength={5}
            value={expiry}
            onChange={(event) => {
              touch('cardExpiry');
              setExpiry(formatExpiry(event.target.value));
            }}
            error={errorFor('cardExpiry')}
          />
          <TextField
            label='Código de seguridad'
            autoComplete='cc-csc'
            inputMode='numeric'
            placeholder='CVC'
            maxLength={3}
            value={cvc}
            onChange={(event) => {
              touch('cardCvc');
              setCvc(event.target.value.replace(/\D/g, ''));
            }}
            error={errorFor('cardCvc')}
          />
        </div>
        <SelectField
          label='Cuotas'
          options={INSTALLMENT_OPTIONS.map((value) => ({
            value: String(value),
            label: value === 1 ? '1 cuota (contado)' : `${value} cuotas`
          }))}
          value={String(installments)}
          onChange={(event) => setInstallments(Number(event.target.value))}
        />
      </fieldset>

      {formError ? <Alert tone='error'>{formError}</Alert> : null}

      <p className={styles.secure}>
        <Icon name='lock' size={16} />
        Tu tarjeta se valida directamente con la pasarela de pagos: no guardamos su número ni su
        código de seguridad.
      </p>
      <Button type='submit' size='lg' fullWidth loading={submitting}>
        Continuar al resumen
      </Button>
    </form>
  );
}
