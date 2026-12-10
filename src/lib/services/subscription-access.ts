export interface TeamBillingSnapshot {
  stripeSubscriptionId?: string | null;
  stripeSubscriptionStatus?: string | null;
  stripeCurrentPeriodEnd?: Date | string | null;
  manualTrialEndsAt?: Date | string | null;
}

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(["active", "trialing", "canceling"]);

function isFutureInstant(value: Date | string): boolean {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getTime() > Date.now();
}

function hasRecognizedStripeStatus(team: TeamBillingSnapshot): boolean {
  return ACTIVE_SUBSCRIPTION_STATUSES.has(team.stripeSubscriptionStatus ?? "");
}

function hasLegacyStatusOnlyAccess(team: TeamBillingSnapshot): boolean {
  // Preserve the previous behavior for legacy callers/tests that only know the
  // subscription status and do not provide Stripe identifiers or billing end dates.
  return (
    team.stripeSubscriptionId === undefined &&
    team.stripeCurrentPeriodEnd === undefined
  );
}

function hasFutureField(
  value: Date | string | null | undefined
): boolean {
  return Boolean(value) && isFutureInstant(value as Date | string);
}

function hasLiveStripeAccess(team: TeamBillingSnapshot): boolean {
  return Boolean(team.stripeSubscriptionId) || hasFutureField(team.stripeCurrentPeriodEnd);
}

function hasActiveStripeAccess(team: TeamBillingSnapshot): boolean {
  if (!hasRecognizedStripeStatus(team)) {
    return false;
  }
  if (hasLegacyStatusOnlyAccess(team)) {
    return true;
  }
  return hasLiveStripeAccess(team);
}

function hasActiveManualTrial(team: TeamBillingSnapshot): boolean {
  return hasFutureField(team.manualTrialEndsAt);
}

export function hasActiveTeamSubscription(team: TeamBillingSnapshot): boolean {
  return hasActiveStripeAccess(team) || hasActiveManualTrial(team);
}
