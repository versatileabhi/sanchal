import { describe, expect, it } from "vitest";
import {
  levenshteinDistance,
  matchVoiceCustomer,
} from "@/features/voice-checkout/customer-matcher";
import { matchVoiceProduct } from "@/features/voice-checkout/product-matcher";
import { parseVoiceOrder } from "@/features/voice-checkout/voice-parser";
import { createJudgeDemoSnapshot, DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { applyDemoCounterSale } from "@/lib/offline/store-cache";

describe("Feature 1: Bol Ke Bill — Voice-First Checkout", () => {
  const demo = createJudgeDemoSnapshot(new Date("2026-12-22T10:00:00Z"));

  it("matches customers with exact, phonetic (रमेशला -> Ramesh Patil), fuzzy (Levenshtein <= 2), no match, and ambiguous ties", () => {
    expect(levenshteinDistance("ramesh", "ramsh")).toBe(1);

    const exact = matchVoiceCustomer("Ramesh Patil", demo.customers);
    expect(exact.matched?.customerId).toBe("cust-ramesh-patil");
    expect(exact.ambiguous).toBe(false);

    const marathiDative = matchVoiceCustomer("रमेशला दोन दूध द्या", demo.customers);
    expect(marathiDative.matched?.customerId).toBe("cust-ramesh-patil");
    expect(marathiDative.confidence).toBeGreaterThanOrEqual(0.7);

    const fuzzy = matchVoiceCustomer("Ramsh 2 milk", demo.customers);
    expect(fuzzy.matched?.customerId).toBe("cust-ramesh-patil");

    const none = matchVoiceCustomer("Zafar Khan 2 milk", demo.customers);
    expect(none.matched).toBeNull();
    expect(none.candidates).toHaveLength(0);

    // Ambiguous when two customers share first name "Ramesh"
    const ambigCustomers = [
      ...demo.customers,
      {
        ...demo.customers[0]!,
        id: "cust-ramesh-sharma",
        display_name: "Ramesh Sharma",
      },
    ];
    const ambig = matchVoiceCustomer("Ramesh ko 2 milk do", ambigCustomers);
    expect(ambig.ambiguous).toBe(true);
    expect(ambig.matched).toBeNull();
    expect(ambig.candidates.length).toBeGreaterThanOrEqual(2);
  });

  it("resolves vernacular product aliases and flags ambiguous product matches", () => {
    const milk = matchVoiceProduct("दूध", demo.products);
    expect(milk.matched?.productId).toBe("sku-amul-milk-500");

    const sugar = matchVoiceProduct("साखर", demo.products);
    expect(sugar.matched?.productId).toBe("sku-sugar-1kg");

    const oil = matchVoiceProduct("तेल", demo.products);
    expect(oil.matched?.productId).toBe("sku-fortune-oil-1l");

    // Two "Amul" products tie when only "Amul" is spoken
    const ambig = matchVoiceProduct("Amul", demo.products);
    expect(ambig.ambiguous).toBe(true);
    expect(ambig.candidates.length).toBeGreaterThanOrEqual(2);
  });

  it("parses complete Marathi, Hindi, and English multi-item orders with number words and catalog pricing", () => {
    const marathiOrder = parseVoiceOrder(
      "रमेशला दोन दूध, एक किलो साखर, आणि तीन पार्ले जी द्या",
      { products: demo.products, customers: demo.customers },
    );

    expect(marathiOrder.customer.matched?.customerId).toBe("cust-ramesh-patil");
    expect(marathiOrder.items).toHaveLength(3);
    expect(marathiOrder.items[0]?.selectedProduct?.productId).toBe("sku-amul-milk-500");
    expect(marathiOrder.items[0]?.quantity).toBe(2);
    expect(marathiOrder.items[1]?.selectedProduct?.productId).toBe("sku-sugar-1kg");
    expect(marathiOrder.items[1]?.quantity).toBe(1);
    expect(marathiOrder.items[2]?.selectedProduct?.productId).toBe("sku-parle-g-250");
    expect(marathiOrder.items[2]?.quantity).toBe(3);
    // Catalog prices: 2×27 + 1×45 + 3×25 = 54 + 45 + 75 = 174
    expect(marathiOrder.totalEstimatedInr).toBe(174);
    expect(marathiOrder.hasAmbiguity).toBe(false);

    const hindiOrder = parseVoiceOrder(
      "दो मॅगी और एक टाटा नमक UPI",
      { products: demo.products, customers: demo.customers },
    );
    expect(hindiOrder.paymentModeHint).toBe("UPI");
    expect(hindiOrder.items[0]?.quantity).toBe(2);
    expect(hindiOrder.items[0]?.selectedProduct?.productId).toBe("sku-maggi-70g");
    expect(hindiOrder.items[1]?.quantity).toBe(1);
    expect(hindiOrder.items[1]?.selectedProduct?.productId).toBe("sku-tata-salt-1kg");

    const englishOrder = parseVoiceOrder(
      "Ramesh 2 milk and 1 sugar cash",
      { products: demo.products, customers: demo.customers },
    );
    expect(englishOrder.paymentModeHint).toBe("CASH");
    expect(englishOrder.items).toHaveLength(2);
  });

  it("integrates voice draft cart into atomic SplitPay checkout without auto-committing", () => {
    const order = parseVoiceOrder(
      "रमेशला दोन दूध, एक किलो साखर, आणि तीन पार्ले जी द्या",
      { products: demo.products, customers: demo.customers },
    );
    const items = order.items.map((i) => ({
      productId: i.selectedProduct!.productId,
      productName: i.selectedProduct!.productName,
      baseUnitLabel: i.selectedProduct!.baseUnitLabel,
      unitPrice: i.selectedProduct!.sellingPrice,
      quantityBaseUnits: i.quantity,
    }));

    const committed = applyDemoCounterSale(demo, {
      items,
      productId: items[0]!.productId,
      productName: items[0]!.productName,
      baseUnitLabel: items[0]!.baseUnitLabel,
      unitPrice: items[0]!.unitPrice,
      quantityBaseUnits: items[0]!.quantityBaseUnits,
      paymentMode: "SPLIT",
      upiMarkedReceived: true,
      paymentAllocations: [
        { paymentMode: "CASH", amountPaise: 10000 },
        { paymentMode: "UPI", amountPaise: 5000, upiMarkedReceived: true },
        { paymentMode: "KHATA", amountPaise: 2400 },
      ],
      grandTotalPaise: 17400,
      customerId: order.customer.matched!.customerId,
      saleNumber: "GF-VOICE-1",
      idempotencyKey: "voice-split-1",
    });

    expect(committed.sale.store_id).toBe(DEMO_STORE_ID);
    expect(committed.sale.grand_total).toBe(174);
    expect(committed.sale.items).toHaveLength(3);
  });

  it("handles Devanagari digits, unmatched phrases, and payment-only voice hints gracefully", () => {
    const order = parseVoiceOrder("२ दूध, १ साखर, खात्यावर", {
      products: demo.products,
      customers: demo.customers,
    });
    expect(order.paymentModeHint).toBe("KHATA");
    expect(order.items).toHaveLength(2);
    expect(order.items[0]?.quantity).toBe(2);
    expect(order.items[1]?.quantity).toBe(1);

    const unmatched = parseVoiceOrder("3 unknown unicorn item", {
      products: demo.products,
      customers: demo.customers,
    });
    expect(unmatched.hasAmbiguity).toBe(true);
    expect(unmatched.items[0]?.status).toBe("unmatched");
    expect(unmatched.totalEstimatedInr).toBe(0);
  });

  it("detects split/mixed payment hints and unit hints (kg, litre, pack)", () => {
    const order = parseVoiceOrder(
      "रमेशला २ किलो साखर आणि १ लिटर तेल split द्या",
      { products: demo.products, customers: demo.customers },
    );
    expect(order.paymentModeHint).toBe("SPLIT");
    expect(order.items).toHaveLength(2);
    expect(order.items[0]?.unitHint).toBe("किलो");
    expect(order.items[0]?.selectedProduct?.productId).toBe("sku-sugar-1kg");
    expect(order.items[1]?.unitHint).toBe("लिटर");
    expect(order.items[1]?.selectedProduct?.productId).toBe("sku-fortune-oil-1l");
  });

  it("rejects short gibberish and weak fuzzy customer/product matches below confidence threshold", () => {
    const weakCustomer = matchVoiceCustomer("xy", demo.customers);
    expect(weakCustomer.matched).toBeNull();
    expect(weakCustomer.confidence).toBe(0);

    const weakProduct = matchVoiceProduct("zz", demo.products);
    expect(weakProduct.matched).toBeNull();
    expect(weakProduct.confidence).toBeLessThan(0.6);
  });

  it("returns empty parsed order safely on blank or whitespace-only transcripts", () => {
    const blank = parseVoiceOrder("   ", {
      products: demo.products,
      customers: demo.customers,
    });
    expect(blank.items).toHaveLength(0);
    expect(blank.customer.matched).toBeNull();
    expect(blank.totalEstimatedInr).toBe(0);
    expect(blank.paymentModeHint).toBeNull();
  });
});
