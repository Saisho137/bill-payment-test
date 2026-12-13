import type { TransactionStatus } from '@/domain/checkout/transaction';
import type { Problem } from '@/infrastructure/api/problem';

const minutes = (seconds: number): string => {
  const value = Math.max(1, Math.ceil(seconds / 60));
  return `${value} ${value === 1 ? 'minuto' : 'minutos'}`;
};

/** What the customer reads when a payment request is refused */
export function paymentProblemMessage(problem: Problem): string {
  const retryAfter =
    typeof problem['retryAfterSeconds'] === 'number' ? problem['retryAfterSeconds'] : null;
  switch (problem.code) {
    case 'TOO_MANY_PAYMENT_ATTEMPTS':
    case 'TOO_MANY_REQUESTS':
      return retryAfter
        ? `Hiciste demasiados intentos de pago. Inténtalo de nuevo en ${minutes(retryAfter)}.`
        : 'Hiciste demasiados intentos de pago. Espera unos minutos e inténtalo de nuevo.';
    case 'QUOTE_CHANGED':
      return 'El total cambió desde que abriste el resumen. Revisa el nuevo valor antes de pagar.';
    case 'OUT_OF_STOCK':
      return 'Ya no quedan unidades suficientes de este producto.';
    case 'NETWORK_ERROR':
      return 'Se perdió la conexión. Puedes intentarlo de nuevo: no se te cobrará dos veces.';
    case 'PAYMENT_GATEWAY_UNAVAILABLE':
      return 'El servicio de pagos no está disponible en este momento. Inténtalo en unos minutos.';
    case 'REQUEST_IN_PROGRESS':
      return 'Tu pago se está procesando. Espera un momento.';
    default:
      return 'No pudimos procesar el pago. Inténtalo de nuevo.';
  }
}

export interface StatusCopy {
  readonly title: string;
  readonly description: string;
  readonly tone: 'success' | 'error' | 'pending';
}

/** Final screen copy per transaction status (informal "tú", short and actionable) */
export const STATUS_COPY: Record<TransactionStatus, StatusCopy> = {
  PENDING: {
    title: 'Estamos procesando tu pago',
    description: 'Esto suele tardar unos segundos. No cierres esta página.',
    tone: 'pending'
  },
  APPROVED: {
    title: '¡Listo! Tu pago fue aprobado',
    description: 'Separamos tu producto y ya preparamos la entrega.',
    tone: 'success'
  },
  DECLINED: {
    title: 'Tu pago no fue aprobado',
    description: 'Tu banco rechazó la transacción. Puedes intentarlo con otra tarjeta.',
    tone: 'error'
  },
  VOIDED: {
    title: 'El pago fue anulado',
    description: 'No se realizó ningún cobro. Puedes intentarlo de nuevo.',
    tone: 'error'
  },
  ERROR: {
    title: 'No pudimos completar tu pago',
    description: 'Hubo un problema al procesarlo y no se te cobró. Inténtalo de nuevo.',
    tone: 'error'
  }
};
