import type { SupportedLanguage } from "./types";

export interface LanguageOption {
  code: SupportedLanguage;
  nativeLabel: string;
  englishLabel: string;
}

export const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  { code: "mr", nativeLabel: "मराठी", englishLabel: "Marathi" },
  { code: "hi", nativeLabel: "हिन्दी", englishLabel: "Hindi" },
  { code: "en", nativeLabel: "English", englishLabel: "English" },
] as const;

export interface SanchalDictionary {
  brandTagline: string;
  campaignLine: string;
  languageLabel: string;
  languageRuleNote: string;
  nav: {
    home: string;
    login: string;
    onboarding: string;
    dashboard: string;
    quickSale: string;
    inventory: string;
    purchases: string;
    khata: string;
    insights: string;
    signOut: string;
  };
  auth: {
    signInTitle: string;
    signUpTitle: string;
    subtitle: string;
    displayNameLabel: string;
    displayNamePlaceholder: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordHint: string;
    signInCta: string;
    signUpCta: string;
    switchToSignUp: string;
    switchToSignIn: string;
    verificationPending: string;
    configMissingTitle: string;
    configMissingBody: string;
  };
  onboarding: {
    title: string;
    subtitle: string;
    ownerNameLabel: string;
    storeNameLabel: string;
    storeNamePlaceholder: string;
    slugLabel: string;
    slugHint: string;
    phoneLabel: string;
    addressLabel: string;
    upiVpaLabel: string;
    submitCta: string;
    submittingCta: string;
    singleStoreRule: string;
  };
  dashboard: {
    activeStoreLabel: string;
    roleLabel: string;
    sliceNoteTitle: string;
    sliceNoteBody: string;
    recordedSalesLabel: string;
    recordedSalesWindowLabel: string;
    lastUpdatedLabel: string;
    dataCoverageNote: string;
    quickSaleCta: string;
    languageSavedNote: string;
  };
  home: {
    badge: string;
    statusTitle: string;
    statusBody: string;
    openLoginCta: string;
    openOnboardingCta: string;
    openDashboardCta: string;
  };
  inventory: {
    title: string;
    subtitle: string;
    searchPlaceholder: string;
    allCategories: string;
    addProductTitle: string;
    productNameLabel: string;
    brandLabel: string;
    categoryLabel: string;
    baseUnitLabel: string;
    sellingPriceLabel: string;
    mrpLabel: string;
    reorderLevelLabel: string;
    openingQtyLabel: string;
    openingExpiryLabel: string;
    aliasesLabel: string;
    saveProductCta: string;
    adjustStockTitle: string;
    reasonCategoryLabel: string;
    reasonDetailLabel: string;
    deltaLabel: string;
    saveAdjustmentCta: string;
    availableLabel: string;
    batchesLabel: string;
    ledgerTitle: string;
    emptyProducts: string;
    emptyLedger: string;
  };
  quickSale: {
    title: string;
    subtitle: string;
    selectProductLabel: string;
    searchPlaceholder: string;
    quantityLabel: string;
    paymentModeLabel: string;
    cashLabel: string;
    upiLabel: string;
    upiMarkedReceivedLabel: string;
    upiHonestyNote: string;
    khataDisabledNote: string;
    totalLabel: string;
    confirmCta: string;
    confirmingCta: string;
    recentSalesTitle: string;
    emptySales: string;
    noProductsPrompt: string;
  };
  purchases: {
    title: string;
    subtitle: string;
    firstBillTitle: string;
    firstBillBody: string;
    uploadLabel: string;
    uploadHint: string;
    uploadCta: string;
    uploadingCta: string;
    processingStatus: string;
    reviewTitle: string;
    saveLinesCta: string;
    confirmPurchaseCta: string;
    rejectInvoiceCta: string;
    conversionWarning: string;
    taxConventionNote: string;
    recentInvoicesTitle: string;
    emptyInvoices: string;
  };
  insights: {
    title: string;
    subtitle: string;
    overallTitle: string;
    completeBadge: string;
    provisionalBadge: string;
    insufficientBadge: string;
    stockReadinessTitle: string;
    expiryExposureTitle: string;
    windowLabel: string;
    reasonsTitle: string;
    lowStockListTitle: string;
    nearExpiryListTitle: string;
    saathiTitle: string;
    saathiSubtitle: string;
    saathiPlaceholder: string;
    saathiAskCta: string;
    saathiTriggerLabel: string;
    saathiSamplePrompts: readonly string[];
  };
  khata: {
    title: string;
    subtitle: string;
    addCustomerTitle: string;
    customerNameLabel: string;
    customerPhoneLabel: string;
    consentLabel: string;
    addCustomerCta: string;
    balanceDueLabel: string;
    totalCreditsLabel: string;
    totalRepaymentsLabel: string;
    recordPaymentTitle: string;
    paymentAmountLabel: string;
    paymentMethodLabel: string;
    paymentNoteLabel: string;
    recordPaymentCta: string;
    historyTitle: string;
    emptyCustomers: string;
    emptyEntries: string;
    immutableRuleNote: string;
  };
  splitPay: {
    modeLabel: string;
    sheetTitle: string;
    sheetSubtitle: string;
    remainingLabel: string;
    upiConfirmLabel: string;
    khataPrevLabel: string;
    khataAfterLabel: string;
    confirmSplitCta: string;
  };
  expiryRescue: {
    title: string;
    subtitle: string;
    costAtRiskLabel: string;
    projectedRecoveryLabel: string;
    actualRevenueLabel: string;
    approveOfferCta: string;
    applyInSaleCta: string;
    insufficientHistoryNote: string;
  };
  gallaTwin: {
    title: string;
    subtitle: string;
    runChallengeCta: string;
    simulatedOfflineLabel: string;
    syncedLabel: string;
  };
  voiceCheckout: {
    title: string;
    subtitle: string;
    micCta: string;
    transcriptLabel: string;
    customerLabel: string;
    confirmCta: string;
    editCta: string;
    cancelCta: string;
  };
  mausamMargin: {
    title: string;
    subtitle: string;
    shareOrderCta: string;
    dismissCta: string;
    insufficientDataTitle: string;
  };
  sastaSupplier: {
    title: string;
    subtitle: string;
    generateOrderCta: string;
    emptyTitle: string;
    emptyBody: string;
  };
  mobileUx: {
    bolHeroTitle: string;
    bolHeroSubtitle: string;
    todayLabel: string;
    billsLabel: string;
    frequentlySoldTitle: string;
    checkoutCtaPrefix: string;
    cashSub: string;
    upiSub: string;
    khataTitle: string;
    khataSub: string;
    splitTitle: string;
    splitSub: string;
    saleCompleteTitle: string;
    shareWhatsAppCta: string;
    doneCta: string;
  };
}

export const DICTIONARIES: Record<SupportedLanguage, SanchalDictionary> = {
  en: {
    brandTagline: "Intelligence for Every Local Business",
    campaignLine: "Parampara Dukaan Ki, Technology Kal Ki",
    languageLabel: "Workspace Language",
    languageRuleNote:
      "Navigation and instructions translate here; your store and branded product names stay exactly as entered.",
    nav: {
      home: "Home",
      login: "Sign In",
      onboarding: "Store Setup",
      dashboard: "Merchant Workspace",
      quickSale: "Quick Sale",
      inventory: "Inventory",
      purchases: "Purchases",
      khata: "Khata",
      insights: "Insights",
      signOut: "Sign Out",
    },
    auth: {
      signInTitle: "Sign in to your kirana store",
      signUpTitle: "Create your merchant account",
      subtitle:
        "Use your email and password to access your single-store merchant workspace.",
      displayNameLabel: "Your Name",
      displayNamePlaceholder: "e.g. Rajesh Kulkarni",
      emailLabel: "Email Address",
      emailPlaceholder: "merchant@example.com",
      passwordLabel: "Password",
      passwordHint: "Minimum 8 characters",
      signInCta: "Sign In",
      signUpCta: "Create Merchant Account",
      switchToSignUp: "New shopkeeper? Create an account",
      switchToSignIn: "Already registered? Sign in",
      verificationPending:
        "Account created. Please check your email inbox to confirm your address before signing in.",
      configMissingTitle: "Supabase environment not configured",
      configMissingBody:
        "Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local to enable authentication.",
    },
    onboarding: {
      title: "Set up your kirana store",
      subtitle:
        "Create your store profile once. You will be added as the active Store Owner.",
      ownerNameLabel: "Owner Name",
      storeNameLabel: "Shop Name (kept untranslated)",
      storeNamePlaceholder: "e.g. Mahalaxmi Kirana & General Stores",
      slugLabel: "Store Link Slug",
      slugHint: "Lowercase letters, numbers, and hyphens only (3–64 characters).",
      phoneLabel: "Shop Phone (Optional)",
      addressLabel: "Shop Address (Optional)",
      upiVpaLabel: "Shop UPI ID / VPA (Optional)",
      submitCta: "Create Store & Continue",
      submittingCta: "Creating Store...",
      singleStoreRule:
        "MVP tenancy creates one store per merchant account under user-scoped Row-Level Security.",
    },
    dashboard: {
      activeStoreLabel: "Active Store",
      roleLabel: "Role",
      sliceNoteTitle: "Quick Sale & Stock Ledger Active",
      sliceNoteBody:
        "Walk-in counter sales deduct stock atomically via FEFO and update GallaFlow-recorded sales.",
      recordedSalesLabel: "GallaFlow-recorded sales",
      recordedSalesWindowLabel: "Date window",
      lastUpdatedLabel: "Last updated",
      dataCoverageNote:
        "Includes only counter sales recorded in GallaFlow—not total unrecorded physical shop turnover. UPI merchant-marked status is not provider verification.",
      quickSaleCta: "New Quick Sale",
      languageSavedNote: "Preferred language updated.",
    },
    home: {
      badge: "Kirana Retail OS",
      statusTitle: "Single-Store Kirana Workspace Ready",
      statusBody:
        "Sign in and complete one-store onboarding to establish your isolated merchant workspace.",
      openLoginCta: "Merchant Sign In",
      openOnboardingCta: "Set Up Store",
      openDashboardCta: "Open Workspace",
    },
    inventory: {
      title: "Catalogue, Batches & Stock Ledger",
      subtitle:
        "All stock lives in batches. Availability is derived from eligible active batches and every movement is append-only.",
      searchPlaceholder: "Search product name, brand, barcode, or alias...",
      allCategories: "All categories",
      addProductTitle: "Add Product + Default Batch",
      productNameLabel: "Product Name (kept untranslated)",
      brandLabel: "Brand (Optional)",
      categoryLabel: "Category (Optional)",
      baseUnitLabel: "Canonical Base Unit",
      sellingPriceLabel: "Selling Price (₹)",
      mrpLabel: "MRP (₹, Optional)",
      reorderLevelLabel: "Reorder Threshold (Optional)",
      openingQtyLabel: "Opening Stock (Base Units)",
      openingExpiryLabel: "Opening Expiry Date (Optional)",
      aliasesLabel: "Marathi / Hindi / Search Aliases (comma-separated)",
      saveProductCta: "Create Product & Default Batch",
      adjustStockTitle: "Manual Stock Adjustment",
      reasonCategoryLabel: "Mandatory Reason Category",
      reasonDetailLabel: "Adjustment Note",
      deltaLabel: "Quantity Change (+/- Base Units)",
      saveAdjustmentCta: "Post Ledger Adjustment",
      availableLabel: "Derived Available",
      batchesLabel: "Batches",
      ledgerTitle: "Recent Append-Only Stock Ledger",
      emptyProducts:
        "No products yet. Add your first item or wait for first-invoice OCR in Slice 5.",
      emptyLedger: "No stock movements recorded yet.",
    },
    quickSale: {
      title: "Quick Sale (Counter POS)",
      subtitle:
        "Record a walk-in counter sale in one tap. Stock deducts atomically via FEFO from eligible batches.",
      selectProductLabel: "Select Product",
      searchPlaceholder: "Filter products or aliases...",
      quantityLabel: "Quantity (Base Units)",
      paymentModeLabel: "Payment Mode",
      cashLabel: "Cash",
      upiLabel: "UPI",
      upiMarkedReceivedLabel: "Merchant marked UPI received at counter",
      upiHonestyNote:
        "Unchecked records UPI as INITIATED. Checking confirms MERCHANT_MARKED_RECEIVED only—never provider-verified.",
      khataDisabledNote:
        "Khata credit mode is disabled in this release until full repayment support is enabled.",
      totalLabel: "Sale Total",
      confirmCta: "Confirm Quick Sale",
      confirmingCta: "Recording Sale...",
      recentSalesTitle: "Recent Counter Sales",
      emptySales: "No counter sales recorded yet.",
      noProductsPrompt: "Add products with stock in Inventory before recording a sale.",
    },
    purchases: {
      title: "Purchases & Supplier Invoice OCR",
      subtitle:
        "Upload a single-page supplier bill, review pack conversions, create missing products, and post batches atomically.",
      firstBillTitle: "Scan your first supplier bill",
      firstBillBody:
        "Your store has no confirmed purchases or catalogue items yet. Upload your first wholesale bill—you can create new products directly during invoice review.",
      uploadLabel: "Upload Supplier Invoice (JPG, PNG, WEBP, or 1-page PDF)",
      uploadHint: "Max 5 MB · Stored in a private bucket · Single page only",
      uploadCta: "Upload & Extract Bill",
      uploadingCta: "Uploading & Queuing OCR...",
      processingStatus: "OCR extraction in progress",
      reviewTitle: "Verify Pack Conversion & Line Items",
      saveLinesCta: "Save Review Changes",
      confirmPurchaseCta: "Confirm Purchase & Add Stock",
      rejectInvoiceCta: "Reject Invoice",
      conversionWarning:
        "Verify purchase_unit × units_per_purchase_unit = base_quantity on every line. Missing conversion blocks confirmation.",
      taxConventionNote:
        "Operational stock cost uses line_total_payable ÷ confirmed base quantity (not GST/ITC accounting advice).",
      recentInvoicesTitle: "Supplier Invoices",
      emptyInvoices: "No supplier invoices uploaded yet.",
    },
    insights: {
      title: "Store Insights & Two-Component Health",
      subtitle:
        "Explainable operational signals from live inventory batches and merchant-configured reorder thresholds.",
      overallTitle: "Store Health Score",
      completeBadge: "Complete (50/50)",
      provisionalBadge: "Provisional / Incomplete",
      insufficientBadge: "Insufficient Data",
      stockReadinessTitle: "1. Stock Readiness",
      expiryExposureTitle: "2. Expiry Exposure",
      windowLabel: "Expiry Window",
      reasonsTitle: "Score Inputs & Reasons",
      lowStockListTitle: "Priority Items Below Threshold",
      nearExpiryListTitle: "Tracked Batches Approaching Expiry",
      saathiTitle: "Galla Saathi",
      saathiSubtitle:
        "Read-only vernacular assistant grounded in live store records.",
      saathiPlaceholder:
        "Ask in Marathi, Hindi, or English (e.g. Aaj kitni sale hui?)",
      saathiAskCta: "Ask Saathi",
      saathiTriggerLabel: "Ask Saathi",
      saathiSamplePrompts: [
        "Aaj kitni sale hui?",
        "Kontya items cha stock kami aahe?",
        "Kaunse items expiry ke paas hain?",
        "Show store health summary",
      ],
    },
    khata: {
      title: "Minimal Customer Khata",
      subtitle:
        "Store-scoped credit ledger. Derived balance = credits given minus repayments received.",
      addCustomerTitle: "Add Store Customer",
      customerNameLabel: "Customer Name",
      customerPhoneLabel: "Phone (Optional)",
      consentLabel: "Customer consented to Khata tracking",
      addCustomerCta: "Add Customer",
      balanceDueLabel: "Balance Due",
      totalCreditsLabel: "Credits Given",
      totalRepaymentsLabel: "Repayments Received",
      recordPaymentTitle: "Record Repayment (PAYMENT_RECEIVED)",
      paymentAmountLabel: "Amount Received (₹)",
      paymentMethodLabel: "Method",
      paymentNoteLabel: "Note (Optional)",
      recordPaymentCta: "Record Repayment",
      historyTitle: "Append-Only Khata History",
      emptyCustomers: "No customers added yet.",
      emptyEntries: "No Khata entries recorded for this customer yet.",
      immutableRuleNote:
        "Historical Khata entries cannot be edited or deleted. Repayments exceeding the balance due are rejected.",
    },
    splitPay: {
      modeLabel: "SplitPay",
      sheetTitle: "SplitPay — Mixed Payment Checkout",
      sheetSubtitle:
        "Allocate exact Cash + UPI + Khata amounts in paise. Only Khata credit posts to customer ledger.",
      remainingLabel: "Remaining to Allocate",
      upiConfirmLabel:
        "Merchant marked UPI allocation received (MERCHANT_MARKED_RECEIVED)",
      khataPrevLabel: "Previous Khata",
      khataAfterLabel: "Updated Khata",
      confirmSplitCta: "Finalize SplitPay Sale",
    },
    expiryRescue: {
      title: "Expiry Rescue — Smart Clearance Engine",
      subtitle:
        "Deterministic loss-prevention from live FEFO batches & historical sales velocity (no external AI guesses).",
      costAtRiskLabel: "Stock Cost at Risk",
      projectedRecoveryLabel: "Projected Recovery",
      actualRevenueLabel: "Actual Clearance Revenue",
      approveOfferCta: "Approve Batch Offer",
      applyInSaleCta: "Sell at Clearance",
      insufficientHistoryNote: "Insufficient sales history — conservative risk shown",
    },
    gallaTwin: {
      title: "Galla Twin — Live Offline Integrity Proof",
      subtitle:
        "Real IndexedDB sync queue, bounded retry + jitter, strict 409 payload validation & reconciliation.",
      runChallengeCta: "Run Offline Integrity Challenge",
      simulatedOfflineLabel: "Simulated Offline Mode (Demo Only)",
      syncedLabel: "Synced",
    },
    voiceCheckout: {
      title: "Bol Ke Bill — Voice Checkout",
      subtitle:
        "Speak Marathi, Hindi, or English orders to stage a catalog-verified draft cart.",
      micCta: "Speak Order",
      transcriptLabel: "Spoken Order (or type fallback)",
      customerLabel: "Customer Auto-Detection",
      confirmCta: "Confirm & Checkout",
      editCta: "Edit in Cart",
      cancelCta: "Cancel",
    },
    mausamMargin: {
      title: "Mausam Margin — Weather Demand Forecast",
      subtitle:
        "Deterministic local demand signals combining tomorrow's free weather forecast with 30-day store velocity.",
      shareOrderCta: "Share Order List with Supplier",
      dismissCta: "Dismiss 24h",
      insufficientDataTitle: "Weather Forecast Unavailable",
    },
    sastaSupplier: {
      title: "Sasta Supplier — Invoice Price Intelligence",
      subtitle:
        "Compare supplier rates mined strictly from your verified OCR purchase invoices (≥80% confidence).",
      generateOrderCta: "Generate Smart Order List",
      emptyTitle: "Upload supplier invoices to unlock price intelligence",
      emptyBody:
        "Confirm at least 3 verified supplier invoices per vendor in Purchases to compare rates and estimate savings.",
    },
    mobileUx: {
      bolHeroTitle: "Bol Ke Bill",
      bolHeroSubtitle: "बोल के बिल बनाएं (Speak to Create Bill)",
      todayLabel: "Today",
      billsLabel: "bills",
      frequentlySoldTitle: "Frequently Sold",
      checkoutCtaPrefix: "Checkout",
      cashSub: "नकद (Instant)",
      upiSub: "PhonePe / GPay / Paytm",
      khataTitle: "Khata (Credit)",
      khataSub: "उधार (Pay Later)",
      splitTitle: "Split Payment",
      splitSub: "Cash + UPI + Khata",
      saleCompleteTitle: "Sale Complete",
      shareWhatsAppCta: "Share on WhatsApp",
      doneCta: "Done",
    },
  },
  mr: {
    brandTagline: "प्रत्येक स्थानिक व्यवसायासाठी स्मार्ट प्रणाली",
    campaignLine: "परंपरा दुकानाची, तंत्रज्ञान उद्याचे",
    languageLabel: "अ‍ॅपची भाषा",
    languageRuleNote:
      "येथे फक्त बटणे आणि सूचना बदलतात; तुमच्या दुकानाचे व ब्रँडेड वस्तूंची नावे जशीच्या तशीच राहतात.",
    nav: {
      home: "मुख्य पृष्ठ",
      login: "साइन इन",
      onboarding: "दुकान नोंदणी",
      dashboard: "दुकान डॅशबोर्ड",
      quickSale: "जलद विक्री",
      inventory: "स्टॉक आणि वस्तू",
      purchases: "खरेदी व बिले",
      khata: "उधार खाते",
      insights: "विश्लेषण व आरोग्य",
      signOut: "बाहेर पडा",
    },
    auth: {
      signInTitle: "तुमच्या किराणा दुकानात साइन इन करा",
      signUpTitle: "नवीन दुकानदार खाते तयार करा",
      subtitle:
        "तुमच्या दुकानाच्या सुरक्षित खात्यासाठी ईमेल आणि पासवर्ड वापरा.",
      displayNameLabel: "तुमचे नाव",
      displayNamePlaceholder: "उदा. राजेश कुलकर्णी",
      emailLabel: "ईमेल पत्ता",
      emailPlaceholder: "merchant@example.com",
      passwordLabel: "पासवर्ड",
      passwordHint: "किमान ८ अक्षरे",
      signInCta: "साइन इन करा",
      signUpCta: "खाते तयार करा",
      switchToSignUp: "नवीन दुकानदार आहात? खाते तयार करा",
      switchToSignIn: "आधीच खाते आहे? साइन इन करा",
      verificationPending:
        "खाते तयार झाले. साइन इन करण्यापूर्वी कृपया ईमेल तपासून पत्ता निश्चित करा.",
      configMissingTitle: "Supabase सेटअप अपूर्ण आहे",
      configMissingBody:
        "लॉगिन सुरू करण्यासाठी .env.local मध्ये NEXT_PUBLIC_SUPABASE_URL आणि NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY भरा.",
    },
    onboarding: {
      title: "तुमचे किराणा दुकान सुरू करा",
      subtitle:
        "एकदा दुकानाची माहिती भरा. तुम्ही या दुकानाचे सक्रिय OWNER व्हाल.",
      ownerNameLabel: "मालकाचे नाव",
      storeNameLabel: "दुकानाचे नाव (भाषांतर केले जात नाही)",
      storeNamePlaceholder: "उदा. Mahalaxmi Kirana & General Stores",
      slugLabel: "दुकान लिंक नाव (Slug)",
      slugHint: "फक्त छोटे इंग्रजी अक्षर, अंक आणि हायफन (३–६४ अक्षरे).",
      phoneLabel: "दुकान फोन (ऐच्छिक)",
      addressLabel: "दुकान पत्ता (ऐच्छिक)",
      upiVpaLabel: "दुकान UPI ID (ऐच्छिक)",
      submitCta: "दुकान तयार करा आणि पुढे जा",
      submittingCta: "दुकान तयार होत आहे...",
      singleStoreRule:
        "सध्या प्रत्येक दुकानदार खात्यासाठी एकच सुरक्षित दुकान तयार होते (RLS संरक्षित).",
    },
    dashboard: {
      activeStoreLabel: "सक्रिय दुकान",
      roleLabel: "भूमिका",
      sliceNoteTitle: "जलद विक्री आणि स्टॉक लेजर सक्रिय",
      sliceNoteBody:
        "काउंटर विक्रीमुळे FEFO नुसार स्टॉक कमी होतो आणि GallaFlow मध्ये नोंदलेली विक्री अपडेट होते.",
      recordedSalesLabel: "GallaFlow मध्ये नोंदलेली विक्री",
      recordedSalesWindowLabel: "कालावधी",
      lastUpdatedLabel: "शेवटचे अपडेट",
      dataCoverageNote:
        "येथे फक्त GallaFlow मध्ये नोंदलेली विक्री दिसते—संपूर्ण दुकानाची न नोंदलेली उलाढाल नाही. दुकानदाराने केलेली UPI नोंद ही बँक/प्रदाता पडताळणी नाही.",
      quickSaleCta: "नवीन जलद विक्री",
      languageSavedNote: "भाषा जतन केली.",
    },
    home: {
      badge: "किराणा रिटेल OS",
      statusTitle: "दुकानदार लॉगिन आणि सुरक्षित खाते तयार",
      statusBody:
        "तुमचे स्वतंत्र दुकान खाते सुरू करण्यासाठी साइन इन करून दुकान नोंदणी पूर्ण करा.",
      openLoginCta: "साइन इन करा",
      openOnboardingCta: "दुकान नोंदवा",
      openDashboardCta: "डॅशबोर्ड उघडा",
    },
    inventory: {
      title: "वस्तू यादी, बॅचेस आणि स्टॉक लेजर",
      subtitle:
        "सर्व स्टॉक बॅचेसमध्ये जतन होतो. उपलब्ध स्टॉक सक्रिय बॅचमधून मोजला जातो आणि प्रत्येक नोंद कायमस्वरूपी असते.",
      searchPlaceholder: "वस्तूचे नाव, ब्रँड, बारकोड किंवा टोपणनाव शोधा...",
      allCategories: "सर्व वर्ग",
      addProductTitle: "नवीन वस्तू + डीफॉल्ट बॅच जोडा",
      productNameLabel: "वस्तूचे नाव (भाषांतर नाही)",
      brandLabel: "ब्रँड (ऐच्छिक)",
      categoryLabel: "वर्ग (ऐच्छिक)",
      baseUnitLabel: "मुख्य मोजमाप एकक",
      sellingPriceLabel: "विक्री किंमत (₹)",
      mrpLabel: "MRP (₹, ऐच्छिक)",
      reorderLevelLabel: "रीऑर्डर पातळी (ऐच्छिक)",
      openingQtyLabel: "सुरुवातीचा स्टॉक (एकके)",
      openingExpiryLabel: "सुरुवातीच्या स्टॉकची एक्सपायरी (ऐच्छिक)",
      aliasesLabel: "मराठी / हिंदी / इतर नावे (स्वल्पविरामाने वेगळे)",
      saveProductCta: "वस्तू आणि बॅच जतन करा",
      adjustStockTitle: "मॅन्युअल स्टॉक दुरुस्ती",
      reasonCategoryLabel: "आवश्यक कारण",
      reasonDetailLabel: "कारणाचा तपशील",
      deltaLabel: "संख्या बदल (+/- एकके)",
      saveAdjustmentCta: "लेजरमध्ये नोंद करा",
      availableLabel: "उपलब्ध स्टॉक",
      batchesLabel: "बॅचेस",
      ledgerTitle: "अलीकडील स्टॉक लेजर नोंदी",
      emptyProducts: "अजून कोणतीही वस्तू नोंदवलेली नाही.",
      emptyLedger: "अजून स्टॉक हालचाली नोंदलेल्या नाहीत.",
    },
    quickSale: {
      title: "जलद विक्री (काउंटर)",
      subtitle:
        "काउंटरवरील विक्री त्वरित नोंदवा. FEFO नियमानुसार योग्य बॅचमधून स्टॉक आपोआप कमी होतो.",
      selectProductLabel: "वस्तू निवडा",
      searchPlaceholder: "वस्तू किंवा टोपणनाव शोधा...",
      quantityLabel: "संख्या (मुख्य एकके)",
      paymentModeLabel: "पेमेंट प्रकार",
      cashLabel: "रोख (Cash)",
      upiLabel: "UPI",
      upiMarkedReceivedLabel: "दुकानदाराने UPI मिळाल्याची नोंद केली",
      upiHonestyNote:
        "खूण न केल्यास INITIATED नोंदवले जाते. खूण केल्यास फक्त MERCHANT_MARKED_RECEIVED नोंदवले जाते (प्रदाता पडताळणी नाही).",
      khataDisabledNote:
        "सध्या उधार (Khata) पर्याय बंद आहे.",
      totalLabel: "एकूण रक्कम",
      confirmCta: "विक्री पक्की करा",
      confirmingCta: "विक्री नोंदवत आहे...",
      recentSalesTitle: "अलीकडील काउंटर विक्री",
      emptySales: "अजून कोणतीही काउंटर विक्री नोंदलेली नाही.",
      noProductsPrompt: "विक्री नोंदवण्यापूर्वी स्टॉक आणि वस्तू विभागात वस्तू जोडा.",
    },
    purchases: {
      title: "खरेदी व सप्लायर बिल OCR",
      subtitle:
        "एक-पानी सप्लायर बिल अपलोड करा, पॅक रूपांतरण तपासा, नवीन वस्तू जोडा आणि स्टॉक बॅचमध्ये जमा करा.",
      firstBillTitle: "तुमचे पहिले सप्लायर बिल स्कॅन करा",
      firstBillBody:
        "तुमच्या दुकानात अजून खरेदी किंवा वस्तू नोंदलेल्या नाहीत. पहिले घाऊक बिल अपलोड करा—बिल तपासणीत थेट नवीन वस्तू तयार करता येतील.",
      uploadLabel: "सप्लायर बिल अपलोड करा (JPG, PNG, WEBP किंवा १-पानी PDF)",
      uploadHint: "कमाल ५ MB · खाजगी स्टोरेज · फक्त १ पान",
      uploadCta: "बिल अपलोड करा व वाचा",
      uploadingCta: "अपलोड व OCR सुरू आहे...",
      processingStatus: "OCR प्रक्रिया सुरू आहे",
      reviewTitle: "पॅक रूपांतरण व वस्तू तपासा",
      saveLinesCta: "बदल जतन करा",
      confirmPurchaseCta: "खरेदी पक्की करा व स्टॉक जोडा",
      rejectInvoiceCta: "बिल नाकारा",
      conversionWarning:
        "प्रत्येक ओळीवर purchase_unit × units_per_purchase_unit = base_quantity तपासा.",
      taxConventionNote:
        "स्टॉक खर्च मोजण्यासाठी line_total_payable ÷ base_quantity वापरले जाते (GST सल्ला नाही).",
      recentInvoicesTitle: "सप्लायर बिले",
      emptyInvoices: "अजून कोणतेही बिल अपलोड केलेले नाही.",
    },
    insights: {
      title: "दुकान माहिती व आरोग्य गुण",
      subtitle:
        "सक्रिय बॅच आणि रीऑर्डर पातळीवर आधारित स्पष्ट दोन-घटक आरोग्य मूल्यांकन.",
      overallTitle: "दुकान आरोग्य गुण",
      completeBadge: "पूर्ण (५०/५०)",
      provisionalBadge: "अंशतः / अपूर्ण",
      insufficientBadge: "डेटा अपुरा",
      stockReadinessTitle: "१. स्टॉक तयारी",
      expiryExposureTitle: "२. एक्सपायरी जोखीम",
      windowLabel: "एक्सपायरी कालावधी",
      reasonsTitle: "गुणांची कारणे आणि माहिती",
      lowStockListTitle: "कमी स्टॉक असलेल्या वस्तू",
      nearExpiryListTitle: "एक्सपायरी जवळ आलेल्या बॅचेस",
      saathiTitle: "गल्ला साथी (Saathi)",
      saathiSubtitle:
        "फक्त वाचनीय सहाय्यक — थेट तुमच्या दुकानाच्या नोंदीतून उत्तरे.",
      saathiPlaceholder:
        "मराठी, हिंदी किंवा इंग्रजीत विचारा (उदा. कोणत्या वस्तूंचा स्टॉक कमी आहे?)",
      saathiAskCta: "साथीला विचारा",
      saathiTriggerLabel: "Saathi ला विचारा",
      saathiSamplePrompts: [
        "आजची विक्री किती झाली?",
        "कोणत्या वस्तूंचा स्टॉक कमी आहे?",
        "कोणत्या वस्तू एक्सपायरीच्या जवळ आहेत?",
        "Store health summary",
      ],
    },
    khata: {
      title: "ग्राहक उधार खाते (Khata)",
      subtitle:
        "दुकान-मर्यादित खातेवही. शिल्लक बाकी = दिलेले उधार वजा मिळालेली परतफेड.",
      addCustomerTitle: "नवीन ग्राहक जोडा",
      customerNameLabel: "ग्राहकाचे नाव",
      customerPhoneLabel: "फोन (ऐच्छिक)",
      consentLabel: "ग्राहकाची उधार नोंदीस संमती आहे",
      addCustomerCta: "ग्राहक जोडा",
      balanceDueLabel: "बाकी रक्कम",
      totalCreditsLabel: "एकूण उधार",
      totalRepaymentsLabel: "मिळालेली परतफेड",
      recordPaymentTitle: "परतफेड नोंदवा (PAYMENT_RECEIVED)",
      paymentAmountLabel: "मिळालेली रक्कम (₹)",
      paymentMethodLabel: "पद्धत",
      paymentNoteLabel: "नोंद (ऐच्छिक)",
      recordPaymentCta: "परतफेड नोंदवा",
      historyTitle: "कायमस्वरूपी खाते नोंदी",
      emptyCustomers: "अजून कोणताही ग्राहक जोडलेला नाही.",
      emptyEntries: "या ग्राहकासाठी अजून नोंदी नाहीत.",
      immutableRuleNote:
        "जुन्या नोंदी बदलता किंवा हटवता येत नाहीत. बाकीपेक्षा जास्त रक्कम स्वीकारली जात नाही.",
    },
    splitPay: {
      modeLabel: "स्प्लिट पे (SplitPay)",
      sheetTitle: "SplitPay — मिश्र पेमेंट बिल",
      sheetSubtitle:
        "रोख + UPI + उधार रक्कम अचूक पैसे स्वरूपात वाटा. फक्त उधार हिस्सा ग्राहकाच्या खात्यात जातो.",
      remainingLabel: "शिल्लक वाटप",
      upiConfirmLabel:
        "दुकानदाराने UPI रक्कम मिळाल्याची पुष्टी केली (MERCHANT_MARKED_RECEIVED)",
      khataPrevLabel: "मागील उधार",
      khataAfterLabel: "नवीन उधार",
      confirmSplitCta: "SplitPay बिल पक्के करा",
    },
    expiryRescue: {
      title: "एक्सपायरी रेस्क्यू — स्मार्ट क्लिअरन्स",
      subtitle:
        "सक्रिय FEFO बॅच व विक्री वेगावर आधारित तोटा-बचाव गणना.",
      costAtRiskLabel: "धोक्यातील स्टॉक किंमत",
      projectedRecoveryLabel: "अपेक्षित वसुली",
      actualRevenueLabel: "प्रत्यक्ष क्लिअरन्स विक्री",
      approveOfferCta: "ऑफर मंजूर करा",
      applyInSaleCta: "क्लिअरन्स दरात विका",
      insufficientHistoryNote: "विक्री इतिहास अपुरा — सुरक्षित अंदाज",
    },
    gallaTwin: {
      title: "गल्ला ट्विन — ऑफलाइन अखंडता पुरावा",
      subtitle:
        "खरी IndexedDB रांग, बाउंडेड रीट्राय व अचूक 409 पडताळणी.",
      runChallengeCta: "ऑफलाइन अखंडता चाचणी चालवा",
      simulatedOfflineLabel: "सिम्युलेटेड ऑफलाइन (फक्त डेमो)",
      syncedLabel: "Synced",
    },
    voiceCheckout: {
      title: "बोल के बिल — आवाजाने बिल बनवा",
      subtitle:
        "मराठी, हिंदी किंवा इंग्रजीत ऑर्डर बोला आणि थेट कॅटलॉग दराने मसुदा बिल तयार करा.",
      micCta: "ऑर्डर बोला",
      transcriptLabel: "ऐकलेली ऑर्डर (किंवा टाइप करा)",
      customerLabel: "ग्राहक ओळख",
      confirmCta: "पुष्टी करा व बिल करा",
      editCta: "कार्टमध्ये बदला",
      cancelCta: "रद्द करा",
    },
    mausamMargin: {
      title: "मौसम मार्जिन — हवामान मागणी अंदाज",
      subtitle:
        "उद्याच्या हवामान व मागील ३० दिवसांच्या विक्री वेगावर आधारित स्टॉक सूचना.",
      shareOrderCta: "सप्लायरला ऑर्डर पाठवा",
      dismissCta: "२४ तास लपवा",
      insufficientDataTitle: "हवामान माहिती उपलब्ध नाही",
    },
    sastaSupplier: {
      title: "सस्ता सप्लायर — बिल दर तुलना",
      subtitle:
        "तपासलेल्या OCR खरेदी बिलांमधून (≥८०% अचूकता) स्वस्त सप्लायर शोधा.",
      generateOrderCta: "स्मार्ट ऑर्डर यादी तयार करा",
      emptyTitle: "दर तुलना पाहण्यासाठी सप्लायर बिले अपलोड करा",
      emptyBody:
        "किंमत तुलना व बचतीचा अंदाज पाहण्यासाठी खरेदी विभागात किमान ३ तपासलेली बिले पक्की करा.",
    },
    mobileUx: {
      bolHeroTitle: "बोल के बिल",
      bolHeroSubtitle: "बोलून झटपट बिल बनवा (Speak to Create Bill)",
      todayLabel: "आज",
      billsLabel: "बिले",
      frequentlySoldTitle: "नेहमी विकल्या जाणाऱ्या वस्तू",
      checkoutCtaPrefix: "बिल करा",
      cashSub: "रोख (तत्काळ)",
      upiSub: "PhonePe / GPay / Paytm",
      khataTitle: "उधार खाते (Khata)",
      khataSub: "उधार (नंतर भरा)",
      splitTitle: "स्प्लिट पे (SplitPay)",
      splitSub: "रोख + UPI + खाते",
      saleCompleteTitle: "विक्री पूर्ण झाली",
      shareWhatsAppCta: "WhatsApp वर पाठवा",
      doneCta: "पूर्ण",
    },
  },
  hi: {
    brandTagline: "हर स्थानीय व्यवसाय के लिए स्मार्ट प्रणाली",
    campaignLine: "परंपरा दुकान की, टेक्नॉलॉजी कल की",
    languageLabel: "ऐप की भाषा",
    languageRuleNote:
      "यहाँ केवल मेनू और निर्देश अनुवादित होते हैं; आपकी दुकान और ब्रांडेड सामान के नाम वैसे ही रहते हैं।",
    nav: {
      home: "होम",
      login: "साइन इन",
      onboarding: "दुकान सेटअप",
      dashboard: "व्यापारी कार्यक्षेत्र",
      quickSale: "त्वरित बिक्री",
      inventory: "इन्वेंटरी और स्टॉक",
      purchases: "खरीद और बिल",
      khata: "खाता",
      insights: "इनसाइट्स और स्वास्थ्य",
      signOut: "साइन आउट",
    },
    auth: {
      signInTitle: "अपनी किराना दुकान में साइन इन करें",
      signUpTitle: "नया दुकानदार खाता बनाएँ",
      subtitle:
        "अपनी दुकान के सुरक्षित कार्यक्षेत्र के लिए ईमेल और पासवर्ड दर्ज करें।",
      displayNameLabel: "आपका नाम",
      displayNamePlaceholder: "उदा. राजेश कुलकर्णी",
      emailLabel: "ईमेल पता",
      emailPlaceholder: "merchant@example.com",
      passwordLabel: "पासवर्ड",
      passwordHint: "कम से कम 8 अक्षर",
      signInCta: "साइन इन करें",
      signUpCta: "खाता बनाएँ",
      switchToSignUp: "नए दुकानदार हैं? नया खाता बनाएँ",
      switchToSignIn: "पहले से खाता है? साइन इन करें",
      verificationPending:
        "खाता बन गया है। साइन इन करने से पहले कृपया अपना ईमेल सत्यापित करें।",
      configMissingTitle: "Supabase कॉन्फ़िगरेशन उपलब्ध नहीं है",
      configMissingBody:
        "लॉगिन सक्षम करने के लिए .env.local में NEXT_PUBLIC_SUPABASE_URL और NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY सेट करें।",
    },
    onboarding: {
      title: "अपनी किराना दुकान सेट करें",
      subtitle:
        "एक बार दुकान की जानकारी दर्ज करें। आपको सक्रिय OWNER के रूप में जोड़ा जाएगा।",
      ownerNameLabel: "दुकानदार का नाम",
      storeNameLabel: "दुकान का नाम (अनुवाद नहीं किया जाता)",
      storeNamePlaceholder: "उदा. Mahalaxmi Kirana & General Stores",
      slugLabel: "दुकान लिंक स्लग",
      slugHint: "केवल छोटे अंग्रेज़ी अक्षर, अंक और हाइफ़न (3–64 अक्षर)।",
      phoneLabel: "दुकान फ़ोन (वैकल्पिक)",
      addressLabel: "दुकान का पता (वैकल्पिक)",
      upiVpaLabel: "दुकान UPI ID (वैकल्पिक)",
      submitCta: "दुकान बनाएँ और आगे बढ़ें",
      submittingCta: "दुकान बन रही है...",
      singleStoreRule:
        "MVP में प्रति व्यापारी एक सुरक्षित दुकान बनाई जाती है (Row-Level Security द्वारा सुरक्षित)।",
    },
    dashboard: {
      activeStoreLabel: "सक्रिय दुकान",
      roleLabel: "भूमिका",
      sliceNoteTitle: "त्वरित बिक्री और स्टॉक लेज़र सक्रिय",
      sliceNoteBody:
        "काउंटर बिक्री FEFO क्रम से स्टॉक घटाती है और GallaFlow में दर्ज बिक्री अपडेट करती है।",
      recordedSalesLabel: "GallaFlow में दर्ज बिक्री",
      recordedSalesWindowLabel: "तिथि अवधि",
      lastUpdatedLabel: "अंतिम अपडेट",
      dataCoverageNote:
        "इसमें केवल GallaFlow में दर्ज बिक्री शामिल है—दुकान का कुल अनरिकॉर्डेड कारोबार नहीं। व्यापारी द्वारा चिह्नित UPI स्थिति प्रोवाइडर सत्यापन नहीं है।",
      quickSaleCta: "नई त्वरित बिक्री",
      languageSavedNote: "पसंदीदा भाषा सहेजी गई।",
    },
    home: {
      badge: "किराना रिटेल OS",
      statusTitle: "व्यापारी लॉगिन और सुरक्षित कार्यक्षेत्र तैयार",
      statusBody:
        "अपना सुरक्षित दुकान कार्यक्षेत्र शुरू करने के लिए साइन इन करें और दुकान सेटअप पूरा करें।",
      openLoginCta: "साइन इन करें",
      openOnboardingCta: "दुकान सेट करें",
      openDashboardCta: "कार्यक्षेत्र खोलें",
    },
    inventory: {
      title: "उत्पाद सूची, बैच और स्टॉक लेज़र",
      subtitle:
        "सारा स्टॉक बैच में रहता है। उपलब्ध मात्रा सक्रिय बैच से निकाली जाती है और हर एंट्री अपरिवर्तनीय होती है।",
      searchPlaceholder: "सामान का नाम, ब्रांड, बारकोड या उपनाम खोजें...",
      allCategories: "सभी श्रेणियाँ",
      addProductTitle: "नया सामान + डिफ़ॉल्ट बैच जोड़ें",
      productNameLabel: "सामान का नाम (अनुवाद नहीं)",
      brandLabel: "ब्रांड (वैकल्पिक)",
      categoryLabel: "श्रेणी (वैकल्पिक)",
      baseUnitLabel: "मानक बेस यूनिट",
      sellingPriceLabel: "बिक्री मूल्य (₹)",
      mrpLabel: "MRP (₹, वैकल्पिक)",
      reorderLevelLabel: "रीऑर्डर स्तर (वैकल्पिक)",
      openingQtyLabel: "शुरुआती स्टॉक (बेस यूनिट)",
      openingExpiryLabel: "शुरुआती एक्सपायरी तारीख (वैकल्पिक)",
      aliasesLabel: "मराठी / हिंदी / खोज उपनाम (कॉमा से अलग)",
      saveProductCta: "सामान और बैच सहेजें",
      adjustStockTitle: "मैनुअल स्टॉक समायोजन",
      reasonCategoryLabel: "अनिवार्य कारण श्रेणी",
      reasonDetailLabel: "समायोजन विवरण",
      deltaLabel: "मात्रा परिवर्तन (+/- बेस यूनिट)",
      saveAdjustmentCta: "लेज़र में दर्ज करें",
      availableLabel: "उपलब्ध स्टॉक",
      batchesLabel: "बैच",
      ledgerTitle: "हाल की स्टॉक लेज़र प्रविष्टियाँ",
      emptyProducts: "अभी कोई सामान दर्ज नहीं है।",
      emptyLedger: "अभी तक कोई स्टॉक गतिविधि दर्ज नहीं हुई है।",
    },
    quickSale: {
      title: "त्वरित बिक्री (काउंटर)",
      subtitle:
        "काउंटर की बिक्री तुरंत दर्ज करें। FEFO नियम से सही बैच से स्टॉक अपने-आप घटता है।",
      selectProductLabel: "सामान चुनें",
      searchPlaceholder: "सामान या उपनाम खोजें...",
      quantityLabel: "मात्रा (बेस यूनिट)",
      paymentModeLabel: "भुगतान माध्यम",
      cashLabel: "नकद (Cash)",
      upiLabel: "UPI",
      upiMarkedReceivedLabel: "दुकानदार ने काउंटर पर UPI प्राप्त चिह्नित किया",
      upiHonestyNote:
        "अनचेक रखने पर INITIATED दर्ज होता है। चेक करने पर केवल MERCHANT_MARKED_RECEIVED दर्ज होता है—प्रोवाइडर सत्यापित नहीं।",
      khataDisabledNote:
        "पूर्ण उधार व भुगतान वापसी जुड़ने तक Khata विकल्प बंद है।",
      totalLabel: "कुल राशि",
      confirmCta: "बिक्री पक्की करें",
      confirmingCta: "बिक्री दर्ज हो रही है...",
      recentSalesTitle: "हाल की काउंटर बिक्री",
      emptySales: "अभी तक कोई काउंटर बिक्री दर्ज नहीं हुई है।",
      noProductsPrompt: "बिक्री दर्ज करने से पहले इन्वेंटरी में स्टॉक वाला सामान जोड़ें।",
    },
    purchases: {
      title: "खरीद और सप्लायर बिल OCR",
      subtitle:
        "एक-पन्ने का सप्लायर बिल अपलोड करें, पैक रूपांतरण जाँचें, नया सामान बनाएँ और स्टॉक बैच जोड़ें।",
      firstBillTitle: "अपना पहला सप्लायर बिल स्कैन करें",
      firstBillBody:
        "आपकी दुकान में अभी कोई खरीद या सामान दर्ज नहीं है। पहला थोक बिल अपलोड करें—समीक्षा के दौरान ही नया सामान बनाया जा सकता है।",
      uploadLabel: "सप्लायर बिल अपलोड करें (JPG, PNG, WEBP, या 1-पन्ने का PDF)",
      uploadHint: "अधिकतम 5 MB · निजी स्टोरेज · केवल 1 पृष्ठ",
      uploadCta: "बिल अपलोड करें और पढ़ें",
      uploadingCta: "अपलोड और OCR कतार में...",
      processingStatus: "OCR प्रक्रिया चल रही है",
      reviewTitle: "पैक रूपांतरण और आइटम सत्यापित करें",
      saveLinesCta: "समीक्षा सहेजें",
      confirmPurchaseCta: "खरीद पक्की करें और स्टॉक जोड़ें",
      rejectInvoiceCta: "बिल अस्वीकार करें",
      conversionWarning:
        "हर पंक्ति में purchase_unit × units_per_purchase_unit = base_quantity सत्यापित करें।",
      taxConventionNote:
        "स्टॉक लागत line_total_payable ÷ base_quantity से निकाली जाती है (यह GST/ITC सलाह नहीं है)।",
      recentInvoicesTitle: "सप्लायर बिल",
      emptyInvoices: "अभी तक कोई सप्लायर बिल अपलोड नहीं हुआ है।",
    },
    insights: {
      title: "दुकान इनसाइट्स और दो-घटक स्वास्थ्य स्कोर",
      subtitle:
        "सक्रिय बैच और रीऑर्डर सीमाओं से प्राप्त पारदर्शी संचालन संकेत।",
      overallTitle: "दुकान स्वास्थ्य स्कोर",
      completeBadge: "पूर्ण (50/50)",
      provisionalBadge: "अस्थायी / अधूरा",
      insufficientBadge: "डेटा अपर्याप्त",
      stockReadinessTitle: "1. स्टॉक तैयारी",
      expiryExposureTitle: "2. एक्सपायरी जोखिम",
      windowLabel: "एक्सपायरी अवधि",
      reasonsTitle: "स्कोर के कारण और इनपुट",
      lowStockListTitle: "रीऑर्डर सीमा से कम सामान",
      nearExpiryListTitle: "एक्सपायरी के पास वाले बैच",
      saathiTitle: "गल्ला साथी (Saathi)",
      saathiSubtitle:
        "केवल जानकारी पढ़ने वाला सहायक — सीधे लाइव दुकान डेटा से उत्तर।",
      saathiPlaceholder:
        "मराठी, हिंदी या अंग्रेज़ी में पूछें (उदा. आज कितनी बिक्री हुई?)",
      saathiAskCta: "साथी से पूछें",
      saathiTriggerLabel: "Saathi से पूछें",
      saathiSamplePrompts: [
        "आज कितनी बिक्री हुई?",
        "किस सामान का स्टॉक कम है?",
        "कौनसे आइटम एक्सपायरी के पास हैं?",
        "Store health summary",
      ],
    },
    khata: {
      title: "ग्राहक उधार खाता (Khata)",
      subtitle:
        "दुकान-सीमित खाता बही। बकाया राशि = दिया गया उधार घटा प्राप्त भुगतान।",
      addCustomerTitle: "नया ग्राहक जोड़ें",
      customerNameLabel: "ग्राहक का नाम",
      customerPhoneLabel: "फ़ोन (वैकल्पिक)",
      consentLabel: "ग्राहक ने खाता ट्रैकिंग की सहमति दी है",
      addCustomerCta: "ग्राहक जोड़ें",
      balanceDueLabel: "बकाया राशि",
      totalCreditsLabel: "कुल उधार",
      totalRepaymentsLabel: "कुल भुगतान प्राप्त",
      recordPaymentTitle: "भुगतान वापसी दर्ज करें (PAYMENT_RECEIVED)",
      paymentAmountLabel: "प्राप्त राशि (₹)",
      paymentMethodLabel: "माध्यम",
      paymentNoteLabel: "नोट (वैकल्पिक)",
      recordPaymentCta: "भुगतान दर्ज करें",
      historyTitle: "अपरिवर्तनीय खाता इतिहास",
      emptyCustomers: "अभी कोई ग्राहक नहीं जोड़ा गया है।",
      emptyEntries: "इस ग्राहक के लिए अभी कोई प्रविष्टि नहीं है।",
      immutableRuleNote:
        "पुरानी प्रविष्टियाँ बदली या हटाई नहीं जा सकतीं। बकाया से अधिक भुगतान स्वीकार नहीं किया जाता।",
    },
    splitPay: {
      modeLabel: "SplitPay",
      sheetTitle: "SplitPay — मिश्रित भुगतान",
      sheetSubtitle:
        "नकद + UPI + खाता राशि सटीक पैसे में बाँटें। केवल खाता हिस्सा ग्राहक खाते में जुड़ता है।",
      remainingLabel: "बाकी आवंटन",
      upiConfirmLabel:
        "दुकानदार ने UPI राशि प्राप्त की पुष्टि की (MERCHANT_MARKED_RECEIVED)",
      khataPrevLabel: "पिछला बकाया",
      khataAfterLabel: "नया बकाया",
      confirmSplitCta: "SplitPay बिल पक्का करें",
    },
    expiryRescue: {
      title: "Expiry Rescue — स्मार्ट क्लियरेंस",
      subtitle:
        "लाइव FEFO बैच और बिक्री गति से नुकसान-रोकथाम गणना।",
      costAtRiskLabel: "जोखिम स्टॉक लागत",
      projectedRecoveryLabel: "अनुमानित रिकवरी",
      actualRevenueLabel: "वास्तविक क्लियरेंस बिक्री",
      approveOfferCta: "ऑफर स्वीकृत करें",
      applyInSaleCta: "क्लियरेंस पर बेचें",
      insufficientHistoryNote: "पर्याप्त बिक्री इतिहास नहीं — सुरक्षित अनुमान",
    },
    gallaTwin: {
      title: "Galla Twin — ऑफ़लाइन अखंडता प्रमाण",
      subtitle:
        "असली IndexedDB कतार, बाउंडेड रीट्राई और सख्त 409 सत्यापन।",
      runChallengeCta: "ऑफ़लाइन अखंडता चुनौती चलाएँ",
      simulatedOfflineLabel: "सिम्युलेटेड ऑफ़लाइन (केवल डेमो)",
      syncedLabel: "Synced",
    },
    voiceCheckout: {
      title: "बोल के बिल — आवाज़ से बिल",
      subtitle:
        "मराठी, हिंदी या अंग्रेज़ी में ऑर्डर बोलें और कैटलॉग दरों से ड्राफ्ट बिल तैयार करें।",
      micCta: "ऑर्डर बोलें",
      transcriptLabel: "सुना गया ऑर्डर (या टाइप करें)",
      customerLabel: "ग्राहक पहचान",
      confirmCta: "पुष्टि करें और बिल बनाएँ",
      editCta: "कार्ट में बदलें",
      cancelCta: "रद्द करें",
    },
    mausamMargin: {
      title: "मौसम मार्जिन — मौसम मांग पूर्वानुमान",
      subtitle:
        "कल के मौसम और पिछले 30 दिनों की बिक्री गति से स्टॉक सुझाव।",
      shareOrderCta: "सप्लायर को ऑर्डर भेजें",
      dismissCta: "24 घंटे छिपाएँ",
      insufficientDataTitle: "मौसम डेटा उपलब्ध नहीं है",
    },
    sastaSupplier: {
      title: "सस्ता सप्लायर — बिल दर तुलना",
      subtitle:
        "सत्यापित OCR खरीद बिलों (≥80% सटीकता) से सबसे किफायती सप्लायर खोजें।",
      generateOrderCta: "स्मार्ट ऑर्डर सूची बनाएँ",
      emptyTitle: "दर तुलना के लिए सप्लायर बिल अपलोड करें",
      emptyBody:
        "दर तुलना और अनुमानित बचत देखने के लिए खरीद अनुभाग में सत्यापित बिल पक्के करें।",
    },
    mobileUx: {
      bolHeroTitle: "बोल के बिल",
      bolHeroSubtitle: "बोल के बिल बनाएँ (Speak to Create Bill)",
      todayLabel: "आज",
      billsLabel: "बिल",
      frequentlySoldTitle: "अक्सर बिकने वाले आइटम",
      checkoutCtaPrefix: "चेकआउट",
      cashSub: "नकद (तुरंत)",
      upiSub: "PhonePe / GPay / Paytm",
      khataTitle: "खाता (उधार)",
      khataSub: "उधार (बाद में भुगतान)",
      splitTitle: "स्प्लिट पेमेंट",
      splitSub: "नकद + UPI + खाता",
      saleCompleteTitle: "बिक्री पूरी हुई",
      shareWhatsAppCta: "WhatsApp पर भेजें",
      doneCta: "हो गया",
    },
  },
};

export function getDictionary(language: SupportedLanguage): SanchalDictionary {
  return DICTIONARIES[language];
}
