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

// Test-only recipient lock for automatic delivery (Campaign Studio, Radar,
// automatic sequences and approved follow-up plans). Same rule as
// OUTBOUND_EMAIL_STOP: once the variable exists, any value except exactly 'off'
// (a typo, an empty string) keeps the lock on, and those paths may only send to
// an address listed in OUTBOUND_TEST_RECIPIENTS (comma-separated; empty = none).
// Manual one-click sends and the owner's "Send test email" are not automatic
// and are not covered here.
export function outboundRecipientLocked(env) {
  return env?.OUTBOUND_RECIPIENT_LOCK !== undefined && env.OUTBOUND_RECIPIENT_LOCK !== 'off';
}

export function outboundTestRecipients(env) {
  return new Set(String(env?.OUTBOUND_TEST_RECIPIENTS || '')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean));
}

export function outboundRecipientAllowed(env, recipient) {
  if (!outboundRecipientLocked(env)) return true;
  const address = String(recipient || '').trim().toLowerCase();
  return Boolean(address) && outboundTestRecipients(env).has(address);
}

export function assertOutboundRecipientAllowed(env, recipient) {
  if (!outboundRecipientAllowed(env, recipient)) {
    throw Object.assign(Error('Automatic delivery is locked to test recipients on this server.'), {
      code: 'OUTBOUND_RECIPIENT_LOCKED', status: 409, deliveryNotAttempted: true, retryable: false
    });
  }
}
