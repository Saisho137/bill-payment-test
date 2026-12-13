import { type FormEvent, useState } from 'react';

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
    <form className={styles.form} noValidate onSubmit={handleSubmit} aria-busy={submitting}>
      <fieldset className={styles.section}>
        <legend className={styles.legend}>Tus datos</legend>
        <TextField
          label='Correo electrónico'
          type='email'
          autoComplete='email'
          inputMode='email'
          value={customer.email}
          onChange={(event) => updateCustomer('email')(event.target.value)}
          error={errors['email']}
        />
        <TextField
          label='Nombre completo'
          autoComplete='name'
          value={customer.fullName}
          onChange={(event) => updateCustomer('fullName')(event.target.value)}
          error={errors['fullName']}
        />
        <TextField
          label='Celular'
          type='tel'
          autoComplete='tel-national'
          inputMode='tel'
          placeholder='300 123 4567'
          value={customer.phone}
          onChange={(event) => updateCustomer('phone')(event.target.value)}
          error={errors['phone']}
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
            onChange={(event) => updateCustomer('legalId')(event.target.value)}
            error={errors['legalId']}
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
          onChange={(event) => updateDelivery('addressLine')(event.target.value)}
          error={errors['addressLine']}
        />
        <div className={styles.row}>
          <TextField
            label='Ciudad'
            autoComplete='address-level2'
            value={delivery.city}
            onChange={(event) => updateDelivery('city')(event.target.value)}
            error={errors['city']}
          />
          <SelectField
            label='Departamento'
            autoComplete='address-level1'
            placeholder='Elige uno'
            options={REGIONS.map((region) => ({ value: region, label: region }))}
            value={delivery.region}
            onChange={(event) => updateDelivery('region')(event.target.value)}
            error={errors['region']}
          />
        </div>
        <TextField
          label='Código postal (opcional)'
          autoComplete='postal-code'
          inputMode='numeric'
          maxLength={6}
          value={delivery.postalCode}
          onChange={(event) => updateDelivery('postalCode')(event.target.value)}
          error={errors['postalCode']}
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
          onChange={(event) => setCardNumber(formatCardNumber(event.target.value))}
          error={errors['cardNumber']}
          adornment={brand ? <CardBrandLogo brand={brand} /> : null}
        />
        <TextField
          label='Nombre en la tarjeta'
          autoComplete='cc-name'
          value={holder}
          onChange={(event) => setHolder(event.target.value)}
          error={errors['cardHolder']}
        />
        <div className={styles.row}>
          <TextField
            label='Vencimiento'
            autoComplete='cc-exp'
            inputMode='numeric'
            placeholder='MM/AA'
            maxLength={5}
            value={expiry}
            onChange={(event) => setExpiry(formatExpiry(event.target.value))}
            error={errors['cardExpiry']}
          />
          <TextField
            label='Código de seguridad'
            autoComplete='cc-csc'
            inputMode='numeric'
            placeholder='CVC'
            maxLength={3}
            value={cvc}
            onChange={(event) => setCvc(event.target.value.replace(/\D/g, ''))}
            error={errors['cardCvc']}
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
