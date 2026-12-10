export interface StripeCustomerReference {
  id: string;
  deleted?: boolean;
  metadata: Record<string, string>;
}

export class StripeCustomerOwnershipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StripeCustomerOwnershipError";
  }
}

export function isStripePaymentMethodOwnedByCustomer(
  attachedCustomerId: string | null,
  expectedCustomerId: string,
): boolean {
  return (
    attachedCustomerId === null || attachedCustomerId === expectedCustomerId
  );
}

interface ResolveStripeCustomerInput {
  userId: string;
  email: string;
  name: string | null;
  userStripeCustomerId: string | null;
  billingStripeCustomerId: string | null;
  retrieveCustomer: (customerId: string) => Promise<StripeCustomerReference>;
  createCustomer: (params: {
    email: string;
    name?: string;
    metadata: { userId: string };
  }) => Promise<StripeCustomerReference>;
}

interface ContractorStripeCustomers {
  retrieve(id: string): Promise<
    | { id: string; deleted: true }
    | { id: string; metadata: Record<string, string> }
  >;
  create(params: {
    email: string;
    name?: string;
    metadata: { userId: string; role: string };
  }): Promise<{ id: string; metadata: Record<string, string> }>;
}

export function contractorStripeCustomerCallbacks(
  customers: ContractorStripeCustomers,
): Pick<ResolveStripeCustomerInput, "retrieveCustomer" | "createCustomer"> {
  return {
    retrieveCustomer: async (id) => {
      const customer = await customers.retrieve(id);
      if ("deleted" in customer) {
        return { id: customer.id, deleted: true, metadata: {} };
      }
      return { id: customer.id, metadata: customer.metadata };
    },
    createCustomer: async (params) => {
      const customer = await customers.create({
        ...params,
        metadata: { ...params.metadata, role: "contractor" },
      });
      return { id: customer.id, metadata: customer.metadata };
    },
  };
}

export async function resolveOwnedStripeCustomerId({
  userId,
  email,
  name,
  userStripeCustomerId,
  billingStripeCustomerId,
  retrieveCustomer,
  createCustomer,
}: ResolveStripeCustomerInput): Promise<string> {
  if (
    userStripeCustomerId &&
    billingStripeCustomerId &&
    userStripeCustomerId !== billingStripeCustomerId
  ) {
    throw new StripeCustomerOwnershipError(
      "Stripe customer records conflict for this account.",
    );
  }

  const linkedCustomerId = userStripeCustomerId ?? billingStripeCustomerId;
  const customer = linkedCustomerId
    ? await retrieveCustomer(linkedCustomerId)
    : await createCustomer({
        email,
        ...(name ? { name } : {}),
        metadata: { userId },
      });

  if (
    customer.deleted ||
    customer.metadata.userId !== userId ||
    (linkedCustomerId && customer.id !== linkedCustomerId)
  ) {
    throw new StripeCustomerOwnershipError(
      "Stripe customer ownership could not be verified for this account.",
    );
  }

  return customer.id;
}
