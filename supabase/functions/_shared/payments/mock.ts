import type {
  BankAccountInfo,
  ChargeRequest,
  ChargeResult,
  PaymentProvider,
  ProviderTransaction,
} from './types.ts';

const defaultId = (): string => crypto.randomUUID();

/** Simulated provider. QR strings are labeled so they are never mistaken for real CoDi QRs. */
export class MockProvider implements PaymentProvider {
  readonly name = 'mock' as const;
  private readonly newId: () => string;

  constructor(newId: () => string = defaultId) {
    this.newId = newId;
  }

  async createCharge(_req: ChargeRequest): Promise<ChargeResult> {
    const externalRequestId = `mock-${this.newId()}`;
    return {
      externalRequestId,
      qrString: `SIMULADO-NO-ES-CODI:${externalRequestId}`,
    };
  }

  async createPushCharge(_req: ChargeRequest & { phone: string }): Promise<{ externalRequestId: string }> {
    return { externalRequestId: `mock-pn-${this.newId()}` };
  }

  // Mock payments are recorded by the mock-pay action, never reconciled from a provider.
  async reconcileCharge(_externalRequestId: string): Promise<ProviderTransaction[]> {
    return [];
  }

  async getTransaction(_externalTransactionId: string): Promise<ProviderTransaction> {
    throw new Error('mock: transactions are not queried from a provider');
  }

  async getAccount(bankAccountId: string): Promise<BankAccountInfo> {
    return { id: bankAccountId, codiStatus: 'ACTIVE' };
  }
}
