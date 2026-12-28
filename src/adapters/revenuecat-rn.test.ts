import { describe, expect, it, vi } from 'vitest';
import {
  createNativeCreditAdapter,
  type RevenueCatNativeStore,
} from './revenuecat-rn';

const product = {
  identifier: 'vendor.credit10',
  title: '10 credits',
  price: 2.99,
  priceString: '$2.99',
  currencyCode: 'USD',
};
const pack = { identifier: 'small', product };

function makeStore() {
  const store = {
    configure: vi.fn(),
    logIn: vi.fn(async (_id: string) => undefined),
    logOut: vi.fn(async () => undefined),
    getOfferings: vi.fn(async () => ({
      all: {
        default: {
          identifier: 'default',
          metadata: null,
          availablePackages: [pack],
        },
      },
    })),
    purchasePackage: vi.fn<RevenueCatNativeStore['purchasePackage']>(
      async () => ({
        transaction: { transactionIdentifier: 'the-store-receipt' },
        productIdentifier: product.identifier,
      })
    ),
  };
  return {
    store,
    adapter: createNativeCreditAdapter({
      apiKey: 'sdk_test_key',
      source: 'apple',
      getStore: () => store,
    }),
  };
}

describe('native store adapter', () => {
  it('passes the transaction from the purchased package to verification', async () => {
    const { store, adapter } = makeStore();
    await adapter.setUserId?.('alice');
    const result = await adapter.purchase({
      offeringId: 'default',
      packageId: 'small',
    });
    expect(store.logIn).toHaveBeenCalledWith('alice');
    expect(store.purchasePackage).toHaveBeenCalledWith(pack);
    expect(result).toMatchObject({
      transactionId: 'the-store-receipt',
      productId: product.identifier,
      priceCents: 299,
    });
  });

  it('requires the actual transaction and exact offering', async () => {
    const { store, adapter } = makeStore();
    await adapter.setUserId?.('alice');
    await expect(
      adapter.purchase({ offeringId: 'obsolete', packageId: 'small' })
    ).rejects.toThrow();
    expect(store.purchasePackage).not.toHaveBeenCalled();
    store.purchasePackage.mockResolvedValue({
      productIdentifier: product.identifier,
    });
    await expect(
      adapter.purchase({ offeringId: 'default', packageId: 'small' })
    ).rejects.toThrow();
  });

  it('does not return an old user’s purchase to a new session', async () => {
    const { store, adapter } = makeStore();
    await adapter.setUserId?.('alice');
    let complete!: (
      value: Awaited<ReturnType<RevenueCatNativeStore['purchasePackage']>>
    ) => void;
    store.purchasePackage.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          complete = resolve;
        })
    );
    const result = adapter.purchase({
      offeringId: 'default',
      packageId: 'small',
    });
    const rejected = expect(result).rejects.toThrow('account changed');
    await vi.waitFor(() => expect(store.purchasePackage).toHaveBeenCalled());
    const signIn = adapter.setUserId?.('bob');
    complete({
      transaction: { transactionIdentifier: 'alice-txn' },
      productIdentifier: product.identifier,
    });
    await rejected;
    await signIn;
    expect(store.logIn).toHaveBeenLastCalledWith('bob');
  });
});
