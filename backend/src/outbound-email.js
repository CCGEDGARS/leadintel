// Optional Worker secret. An unexpected value must never reopen delivery.
// This switch cannot grant permission or undo a provider submission.
export function outboundEmailStopped(env) {
  return env.OUTBOUND_EMAIL_STOP !== undefined && env.OUTBOUND_EMAIL_STOP !== 'off';
}

export function assertOutboundEmailOpen(env) {
  if (outboundEmailStopped(env)) {
    throw Object.assign(Error('Outbound email is temporarily stopped.'), {
      code: 'OUTBOUND_EMAIL_STOPPED', status: 409, deliveryNotAttempted: true, retryable: false
    });
  }
}
