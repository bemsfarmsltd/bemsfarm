import { useState, useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import PageWrapper from "../components/layout/PageWrapper";
import { useCart } from "../context/CartContext";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";
import { getDeliveryFee } from "../utils/delivery";
import { getNairaPrice } from "../utils/currency";
import { getProductImage } from "../utils/productImages";
import AddressAutocomplete from "../components/ui/AddressAutocomplete";
import { NIGERIAN_STATES, normalizeNigerianState, resolveNigerianPostalCode } from "../utils/nigerianStates";

const MONNIFY_API_KEY = import.meta.env.VITE_MONNIFY_API_KEY || "";
const MONNIFY_CONTRACT_CODE = import.meta.env.VITE_MONNIFY_CONTRACT_CODE || "";

const CHECKOUT_CSS = `
  .bf-checkout-wrap {
    background-color: #FAF8F5;
    min-height: 100vh;
    padding-bottom: 90px;
    position: relative;
    font-family: var(--body-font) !important;
  }
  .bf-checkout-wrap h1,
  .bf-checkout-wrap h2,
  .bf-checkout-wrap h3,
  .bf-checkout-wrap h4,
  .bf-checkout-wrap h5,
  .bf-checkout-wrap h6,
  .bf-checkout-wrap p,
  .bf-checkout-wrap span,
  .bf-checkout-wrap strong,
  .bf-checkout-wrap label,
  .bf-checkout-wrap button,
  .bf-checkout-wrap input,
  .bf-checkout-wrap select,
  .bf-checkout-wrap textarea {
    font-family: var(--body-font) !important;
  }
  .bf-checkout-header {
    background-color: #FFFFFF;
    border-bottom: 1px solid rgba(20, 60, 45, 0.08);
    padding: 16px 16px;
    position: relative;
  }
  @media (min-width: 640px) {
    .bf-checkout-header {
      padding: 22px 24px;
    }
  }
  .bf-checkout-header-inner {
    max-width: 1140px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  @media (min-width: 640px) {
    .bf-checkout-header-inner {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
    }
  }
  .bf-stepper-wrap {
    max-width: 1140px;
    margin: 16px auto 20px;
    padding: 0 14px;
  }
  @media (min-width: 640px) {
    .bf-stepper-wrap {
      margin: 22px auto 28px;
      padding: 0 20px;
    }
  }
  .bf-stepper-card {
    background-color: #FFFFFF;
    border: 1px solid rgba(20, 60, 45, 0.08);
    border-radius: 16px;
    padding: 10px 14px;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.02);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  @media (min-width: 640px) {
    .bf-stepper-card {
      padding: 14px 22px;
      gap: 16px;
    }
  }
  .bf-step-item {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-shrink: 0;
  }
  @media (min-width: 640px) {
    .bf-step-item {
      gap: 10px;
    }
  }
  .bf-step-num {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 800;
    flex-shrink: 0;
  }
  @media (min-width: 640px) {
    .bf-step-num {
      width: 28px;
      height: 28px;
      font-size: 12px;
    }
  }
  .bf-step-active {
    background-color: #143c2d;
    color: #FFFFFF;
  }
  .bf-step-inactive {
    background-color: #E5E7EB;
    color: #6B7280;
  }
  .bf-step-title {
    margin: 0;
    font-size: 12px;
    font-weight: 800;
    color: #143c2d;
    white-space: nowrap;
    letter-spacing: -0.01em;
  }
  @media (min-width: 640px) {
    .bf-step-title {
      font-size: 13px;
    }
  }
  .bf-step-sub {
    margin: 0;
    font-size: 11px;
    color: #6B7280;
    white-space: nowrap;
    display: none;
  }
  @media (min-width: 640px) {
    .bf-step-sub {
      display: block;
    }
  }
  .bf-step-line {
    flex: 1;
    height: 2px;
    background-color: #E5E7EB;
    min-width: 12px;
    border-radius: 99px;
  }
  .bf-checkout-main {
    max-width: 1140px;
    margin: 0 auto;
    padding: 0 14px;
  }
  @media (min-width: 640px) {
    .bf-checkout-main {
      padding: 0 20px;
    }
  }
  .bf-checkout-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 20px;
    align-items: start;
  }
  @media (min-width: 960px) {
    .bf-checkout-grid {
      grid-template-columns: 1fr 380px;
      gap: 28px;
    }
  }
  .bf-checkout-card {
    background-color: #FFFFFF;
    border: 1px solid rgba(20, 60, 45, 0.08);
    border-radius: 18px;
    padding: 18px 16px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.02);
  }
  @media (min-width: 640px) {
    .bf-checkout-card {
      border-radius: 20px;
      padding: 26px;
    }
  }
  .bf-location-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  @media (min-width: 640px) {
    .bf-location-grid {
      grid-template-columns: 1fr 1fr 130px;
      gap: 14px;
    }
  }
  .bf-postcode-col {
    grid-column: span 2;
  }
  @media (min-width: 640px) {
    .bf-postcode-col {
      grid-column: span 1;
    }
  }

  @media (max-width: 640px) {
    .bf-checkout-wrap input,
    .bf-checkout-wrap select,
    .bf-checkout-wrap textarea {
      font-size: 16px !important; /* Critical: stops Safari iOS from auto-zooming and shifting layout */
    }
    .bf-checkout-card {
      padding: 16px 14px;
      border-radius: 16px;
    }
    .bf-location-grid {
      grid-template-columns: 1fr;
      gap: 10px;
    }
    .bf-postcode-col {
      grid-column: span 1;
    }
  }
`;

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { cartItems, cartSubtotal, clearCart, appliedCoupon, setAppliedCoupon, removeFromCart } = useCart();

  const pageMountTime = useRef(Date.now());
  const clickCount = useRef(0);
  const keyPressCount = useRef(0);

  useEffect(() => {
    const handleDocumentClick = () => {
      clickCount.current += 1;
    };
    const handleDocumentKeyDown = () => {
      keyPressCount.current += 1;
    };

    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("keydown", handleDocumentKeyDown);

    return () => {
      document.removeEventListener("click", handleDocumentClick);
      document.removeEventListener("keydown", handleDocumentKeyDown);
    };
  }, []);

  const [form, setForm] = useState({
    fullName: user?.name || "",
    email: user?.email || "",
    phone: user?.phone || "",
    address: "",
    city: "",
    state: "Abia State",
    postalCode: "440221",
    latitude: null,
    longitude: null,
  });

  const [payMethod, setPayMethod] = useState("monnify"); // "monnify" | "cod" | "wallet"
  const [codEnabled, setCodEnabled] = useState(true);
  const [customerWallet, setCustomerWallet] = useState(null);
  const [walletPin, setWalletPin] = useState("");
  const [walletConfirmPin, setWalletConfirmPin] = useState("");
  const [showWalletPin, setShowWalletPin] = useState(false);
  const [walletPinModalOpen, setWalletPinModalOpen] = useState(false);
  const [walletPinModalError, setWalletPinModalError] = useState(null);
  const [insufficientWalletModalOpen, setInsufficientWalletModalOpen] = useState(false);
  const [copiedNubanInModal, setCopiedNubanInModal] = useState(false);
  const [copiedWalletAccount, setCopiedWalletAccount] = useState(false);
  const [monnifyConfig, setMonnifyConfig] = useState({
    apiKey: MONNIFY_API_KEY,
    contractCode: MONNIFY_CONTRACT_CODE,
    isTest: MONNIFY_API_KEY.startsWith("MK_TEST_"),
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [monnifyLoaded, setMonnifyLoaded] = useState(false);
  const [paymentRecoveryAvailable, setPaymentRecoveryAvailable] = useState(false);
  const [staleItems, setStaleItems] = useState([]);
  const finalizingReference = useRef(null);

  // Saved Delivery Address Management
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [deliveryMode, setDeliveryMode] = useState("custom"); // "saved" | "custom"
  const [saveAsDefault, setSaveAsDefault] = useState(false);
  const [loadingAddresses, setLoadingAddresses] = useState(false);
  const [showMobileSummary, setShowMobileSummary] = useState(false);

  // Coupon state
  const [couponInput, setCouponInput] = useState("");
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState(null);

  // Delivery Zone State
  const [selectedZone, setSelectedZone] = useState({
    zone_id: "ZONE001",
    zone_name: "Umuahia Urban & Metro",
    delivery_fee: 1000,
    estimated_eta: "30–60 mins",
  });

  const resolveDeliveryZone = async (lat, lng, addressText, city, state) => {
    try {
      const res = await api.post("/locations/verify", {
        latitude: lat,
        longitude: lng,
        address: addressText,
        city: city,
        state: state,
      });
      if (res.data?.zone) {
        const rawFee = res.data.zone.delivery_fee;
        const parsedFee = (rawFee !== undefined && rawFee !== null && !isNaN(Number(rawFee))) ? Number(rawFee) : 1000;
        setSelectedZone({
          zone_id: res.data.zone.zone_id || "ZONE001",
          zone_name: res.data.zone.zone_name || "Standard Delivery Zone",
          delivery_fee: parsedFee,
          estimated_eta: res.data.zone.estimated_delivery_time || "30–60 mins",
        });
      }
    } catch (e) {
      console.warn("Zone verification error:", e);
    }
  };

  useEffect(() => {
    api.get("/orders/payment-settings")
      .then((res) => {
        if (res.data && typeof res.data.cod_enabled === "boolean") {
          setCodEnabled(res.data.cod_enabled);
          if (!res.data.cod_enabled) {
            setPayMethod("monnify");
          }
        }
        if (res.data?.monnify_api_key || res.data?.monnify_contract_code) {
          setMonnifyConfig((prev) => ({
            apiKey: res.data.monnify_api_key || prev.apiKey,
            contractCode: res.data.monnify_contract_code || prev.contractCode,
            isTest:
              typeof res.data.monnify_is_test === "boolean"
                ? res.data.monnify_is_test
                : prev.isTest,
          }));
        }
      })
      .catch((err) => {
        console.warn("Could not fetch payment settings:", err);
      });
  }, []);

  useEffect(() => {
    if (!user) return;
    api.get("/wallet")
      .then((res) => {
        if (res.data?.wallet) setCustomerWallet(res.data.wallet);
      })
      .catch(() => {});
  }, [user]);

  // Auto-finalize order when returning from Monnify hosted checkout (?paymentReference=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rawRef = params.get("paymentReference") || params.get("payment_ref");
    const returnedRef = rawRef
      ? String(rawRef).split("paymentReference=").pop().split("?")[0].trim()
      : "";
    if (!returnedRef || !user || finalizingReference.current === returnedRef) return;

    let pending = null;
    try {
      pending = JSON.parse(localStorage.getItem("bems_pending_checkout") || "null");
    } catch {
      pending = null;
    }
    if (!pending?.intentId) return;

    finalizingReference.current = returnedRef;
    setLoading(true);
    createOrder(returnedRef, { intentId: pending.intentId }, pending.paymentRef || returnedRef)
      .then((orderId) => {
        clearCart();
        localStorage.removeItem("bems_pending_payment_ref");
        localStorage.removeItem("bems_pending_checkout");
        navigate("/order-confirmed", { state: { orderId, reference: returnedRef } });
      })
      .catch((err) => {
        setLoading(false);
        const detail = String(err?.response?.data?.message || err.message || "");
        const lower = detail.toLowerCase();
        const isCancelledOrUnpaid =
          lower.includes("not successful") ||
          lower.includes("not paid") ||
          lower.includes("pending") ||
          lower.includes("cancel") ||
          lower.includes("abandon") ||
          lower.includes("failed");

        // Clean ?paymentReference= from the URL so refreshing doesn't re-trigger
        try {
          window.history.replaceState({}, "", "/checkout");
        } catch {}

        if (isCancelledOrUnpaid) {
          setError("Your payment was not completed. Please select a payment method below to try again.");
          setPaymentRecoveryAvailable(false);
        } else {
          setError(
            "We couldn't confirm your payment right away. If you were debited, please click 'Recover & Verify Payment' below."
          );
          setPaymentRecoveryAvailable(true);
        }
      });
  }, [user]);

  useEffect(() => {
    if (!user) {
      setSavedAddresses([]);
      setDeliveryMode("custom");
      return;
    }
    setLoadingAddresses(true);
    api.get("/addresses")
      .then((res) => {
        const list = res.data.addresses || [];
        setSavedAddresses(list);
        if (list.length > 0) {
          const defaultAddr = list.find((a) => a.is_default) || list[0];
          setSelectedAddressId(defaultAddr.id);
          setDeliveryMode("saved");
          const defaultPostcode = defaultAddr.postal_code || defaultAddr.postalCode || resolveNigerianPostalCode(defaultAddr.state, defaultAddr.city, "", defaultAddr.street_address);
          setForm((f) => ({
            ...f,
            fullName: defaultAddr.receiver_name || f.fullName || user.name || "",
            email: f.email || user.email || "",
            phone: defaultAddr.receiver_phone || f.phone || user.phone || "",
            address: defaultAddr.street_address || "",
            city: defaultAddr.city || "",
            state: defaultAddr.state || f.state || "Abia State",
            postalCode: defaultPostcode || "440221",
            latitude: defaultAddr.latitude || null,
            longitude: defaultAddr.longitude || null,
          }));
          if (defaultAddr.latitude && defaultAddr.longitude) {
            resolveDeliveryZone(defaultAddr.latitude, defaultAddr.longitude, defaultAddr.street_address, defaultAddr.city, defaultAddr.state);
          } else if (defaultAddr.street_address || defaultAddr.city) {
            resolveDeliveryZone(null, null, defaultAddr.street_address, defaultAddr.city, defaultAddr.state);
          }
        } else {
          setDeliveryMode("custom");
          setSaveAsDefault(true);
          setForm((f) => ({
            ...f,
            fullName: f.fullName || user.name || "",
            email: f.email || user.email || "",
            phone: f.phone || user.phone || "",
            postalCode: resolveNigerianPostalCode(f.state || "Abia State", f.city, "", f.address),
          }));
        }
      })
      .catch(() => {})
      .finally(() => setLoadingAddresses(false));
  }, [user]);

  const handleSelectSavedAddress = (addr) => {
    setSelectedAddressId(addr.id);
    setDeliveryMode("saved");
    const matchedPostcode = addr.postal_code || addr.postalCode || resolveNigerianPostalCode(addr.state, addr.city, "", addr.street_address);
    setForm((f) => ({
      ...f,
      fullName: addr.receiver_name || f.fullName || user?.name || "",
      phone: addr.receiver_phone || f.phone || "",
      address: addr.street_address || "",
      city: addr.city || "",
      state: addr.state || "Abia State",
      postalCode: matchedPostcode || "440221",
      latitude: addr.latitude || null,
      longitude: addr.longitude || null,
    }));
    if (addr.latitude && addr.longitude) {
      resolveDeliveryZone(addr.latitude, addr.longitude, addr.street_address, addr.city, addr.state);
    } else if (addr.street_address || addr.city) {
      resolveDeliveryZone(null, null, addr.street_address, addr.city, addr.state);
    }
  };

  const handleUseCustomAddress = () => {
    setDeliveryMode("custom");
    setSelectedAddressId(null);
    setSaveAsDefault(false);
    setForm((f) => ({
      ...f,
      address: "",
      city: "",
      postalCode: resolveNigerianPostalCode(f.state || "Abia State", "", "", ""),
      latitude: null,
      longitude: null,
    }));
    setSelectedZone({
      zone_id: "ZONE001",
      zone_name: "Umuahia Urban & Metro",
      delivery_fee: 1000,
      estimated_eta: "30–60 mins",
    });
  };

  const DELIVERY = getDeliveryFee(cartSubtotal, selectedZone?.delivery_fee);
  const discount = appliedCoupon?.discount || 0;
  const total = Math.max(0, cartSubtotal + DELIVERY - discount);

  useEffect(() => {
    if (document.getElementById("monnify-js")) {
      setMonnifyLoaded(true);
      return;
    }
    const s = document.createElement("script");
    s.id = "monnify-js";
    s.src = "https://sdk.monnify.com/plugin/monnify.js";
    s.async = true;
    s.onload = () => setMonnifyLoaded(true);
    s.onerror = () => console.warn("Monnify script failed to load");
    document.body.appendChild(s);
  }, []);

  const setField = (field) => (e) => {
    const val = e.target.value;
    let detectedState = null;
    let detectedCity = null;

    setForm((f) => {
      const updated = { ...f, [field]: val };

      // Proactively extract state and city as the customer enters address
      if (field === "address" && val && val.trim().length >= 4) {
        const lower = val.toLowerCase();
        for (const st of NIGERIAN_STATES) {
          const cleanSt = st.toLowerCase().replace(" (fct)", "").trim();
          const regex = new RegExp(`\\b${cleanSt}(\\s+state)?\\b`, "i");
          if (regex.test(lower)) {
            updated.state = st;
            detectedState = st;
            break;
          }
        }
        const commonCities = [
          "Umuahia", "Aba", "Ikeja", "Lekki", "Victoria Island", "Ikoyi", "Yaba", "Surulere",
          "Port Harcourt", "Enugu", "Owerri", "Awka", "Onitsha", "Benin City", "Asaba",
          "Warri", "Calabar", "Uyo", "Ibadan", "Abeokuta", "Akure", "Osogbo", "Ilorin",
          "Kaduna", "Zaria", "Kano", "Jos", "Abuja", "Garki", "Wuse", "Maitama", "Kubwa", "Gwarinpa"
        ];
        for (const ct of commonCities) {
          const regex = new RegExp(`\\b${ct}\\b`, "i");
          if (regex.test(lower)) {
            updated.city = ct;
            detectedCity = ct;
            break;
          }
        }
      }

      if (field === "state" || field === "city" || field === "address") {
        const previousAuto = resolveNigerianPostalCode(f.state, f.city, "", f.address);
        if (!f.postalCode || f.postalCode === previousAuto || f.postalCode === "440221") {
          updated.postalCode = resolveNigerianPostalCode(updated.state, updated.city, "", updated.address);
        }
      }
      return updated;
    });

    if (field === "state" || field === "city" || field === "address") {
      const targetState = detectedState || (field === "state" ? val : form.state);
      const targetCity = detectedCity || (field === "city" ? val : form.city);
      const targetAddress = field === "address" ? val : form.address;
      resolveDeliveryZone(form.latitude, form.longitude, targetAddress, targetCity, targetState);
    }
  };

  const validateForm = () => {
    const { fullName, email, phone, address, city, state, latitude, longitude } = form;
    if (!fullName.trim()) return "Full recipient name is required";
    if (!email.trim()) return "Email address is required";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return "Please enter a valid email address";
    if (!phone.trim()) return "Phone number is required";
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 10 || phoneDigits.length > 14) return "Please enter a valid Nigerian phone number";
    if (!address.trim()) return "Street address is required for delivery";
    if (!city.trim()) return "City or area is required";

    if (!latitude || !longitude) {
      return "Please select a verified delivery address from the suggestions or pin your exact location on the map (📍 Pin Map).";
    }
    return null;
  };

  const buildOrderItems = () => {
    const items = [];
    for (const entry of cartItems) {
      const product = entry.product;
      const quantity = entry.quantity;

      if (!product || typeof product.id === "undefined") {
        throw new Error(
          "A cart item is missing product details. Please return to your basket and refresh.",
        );
      }
      const productId = Number(product.id);
      const qty = Number(quantity);
      const price = Number(product.price);

      if (!Number.isInteger(productId)) {
        throw new Error(
          `Invalid product reference for "${product.name || "an item"}".`,
        );
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error(
          `Invalid quantity for "${product.name || "an item"}".`,
        );
      }
      if (!Number.isFinite(price) || price <= 0) {
        throw new Error(
          `Invalid price for "${product.name || "an item"}".`,
        );
      }

      items.push({
        product_id: productId,
        quantity: qty,
        price,
        name: product.name || `Product #${productId}`,
      });
    }
    return items;
  };

  const prepareCheckout = async () => {
    const localItems = buildOrderItems();
    const refreshedItems = [];
    const unavailable = [];

    for (const item of localItems) {
      try {
        const response = await api.get(`/products/${item.product_id}`);
        const product = response.data?.product;
        if (!product) {
          unavailable.push({ id: item.product_id, name: item.name });
          continue;
        }

        const stock = Math.max(Number(product.stock_quantity || 0), Number(product.stock || 0));
        if (product.available_for_sale === false || stock <= 0) {
          unavailable.push({ id: item.product_id, name: product.name || item.name });
          continue;
        }

        if (stock < item.quantity) {
          throw new Error(
            `"${product.name}" only has ${stock} item${stock === 1 ? "" : "s"} left in stock. Please adjust your quantity in the basket.`,
          );
        }

        refreshedItems.push({
          product_id: Number(product.id),
          quantity: item.quantity,
          price: Number(product.price),
        });
      } catch (err) {
        if (err.response?.status === 404) {
          unavailable.push({ id: item.product_id, name: item.name });
        } else if (err.message && !err.response) {
          throw err;
        } else {
          const detail = err.response?.data?.message || err.message;
          throw new Error(detail || "Failed to verify items in your basket.");
        }
      }
    }

    if (unavailable.length > 0) {
      setStaleItems(unavailable);
      const names = unavailable.map((u) => `"${u.name}"`).join(", ");
      throw new Error(
        `${names} ${unavailable.length === 1 ? "is" : "are"} no longer available in our store catalog. Please remove from your cart to proceed.`,
      );
    }

    const subtotal = refreshedItems.reduce(
      (sum, item) => sum + getNairaPrice(item.price) * item.quantity,
      0,
    );
    let calculatedDiscount = 0;
    if (appliedCoupon?.code) {
      const couponResponse = await api.post("/admin/coupons/validate", {
        code: appliedCoupon.code,
        order_total: subtotal,
      });
      if (!couponResponse.data.valid) {
        throw new Error(couponResponse.data.message || "The applied coupon is no longer valid.");
      }
      calculatedDiscount = Number(couponResponse.data.discount) || 0;
    }

    const resolvedFee = (selectedZone?.delivery_fee !== undefined && selectedZone?.delivery_fee !== null && !isNaN(Number(selectedZone.delivery_fee)))
      ? Number(selectedZone.delivery_fee)
      : 1000;

    return {
      items: refreshedItems,
      total: subtotal + resolvedFee - calculatedDiscount,
      zone_id: selectedZone?.zone_id || "ZONE001",
      delivery_fee: resolvedFee,
    };
  };

  const maybePersistAddress = async () => {
    if (!user) return;
    try {
      if (saveAsDefault && form.address.trim()) {
        const pCode = form.postalCode || resolveNigerianPostalCode(form.state, form.city, "", form.address);
        await api.post("/addresses", {
          label: deliveryMode === "custom" ? "Alternate Address" : "Permanent Delivery",
          receiver_name: form.fullName,
          receiver_phone: form.phone,
          street_address: form.address,
          city: form.city,
          state: form.state,
          postal_code: pCode,
          latitude: form.latitude,
          longitude: form.longitude,
          is_default: true,
        });
      }
    } catch (e) {
      console.warn("Failed to persist delivery address:", e);
    }
  };

  const createOrder = async (ref, checkout, merchantPaymentRef) => {
    await maybePersistAddress();

    const finalFee = (checkout.delivery_fee !== undefined && checkout.delivery_fee !== null && !isNaN(Number(checkout.delivery_fee)))
      ? Number(checkout.delivery_fee)
      : ((selectedZone?.delivery_fee !== undefined && selectedZone?.delivery_fee !== null && !isNaN(Number(selectedZone.delivery_fee))) ? Number(selectedZone.delivery_fee) : 1000);

    const payload = {
      items: checkout.items,
      total: checkout.total,
      zone_id: checkout.zone_id || selectedZone?.zone_id || "ZONE001",
      delivery_fee: finalFee,
      payment_method: payMethod,
      payment_pin: payMethod === "wallet" ? walletPin : undefined,
      payment_ref: ref || merchantPaymentRef || undefined,
      payment_reference: merchantPaymentRef || ref || undefined,
      transaction_reference: ref || undefined,
      checkout_intent_id: checkout.intentId || undefined,
      address: `${form.address}, ${form.city}, ${form.state}`,
      city: form.city,
      state: form.state,
      latitude: form.latitude,
      longitude: form.longitude,
      coupon_code: appliedCoupon?.code || undefined,
      behavior_metrics: {
        timeSpent: Math.round((Date.now() - pageMountTime.current) / 1000),
        clicks: clickCount.current,
        keyPresses: keyPressCount.current,
      },
    };
    const res = await api.post("/orders", payload);
    return res.data.orderId || res.data.id;
  };

  // Coupon handling
  const handleApplyCoupon = async (e) => {
    e.preventDefault();
    if (!couponInput.trim()) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const res = await api.post("/admin/coupons/validate", {
        code: couponInput.trim().toUpperCase(),
        order_total: cartSubtotal,
      });
      if (res.data.valid) {
        setAppliedCoupon({
          code: couponInput.trim().toUpperCase(),
          discount: Number(res.data.discount) || 0,
        });
        setCouponInput("");
      } else {
        setCouponError(res.data.message || "Invalid discount coupon.");
      }
    } catch (err) {
      setCouponError(err.response?.data?.message || "Failed to validate coupon.");
    } finally {
      setCouponLoading(false);
    }
  };

  const handleRemoveCoupon = () => {
    setAppliedCoupon(null);
    setCouponError(null);
  };

  // Monnify Gateway Execution
  const handleMonnify = async (e) => {
    e.preventDefault();
    const validationErr = validateForm();
    if (validationErr) {
      setError(validationErr);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    let checkout;
    const paymentReference = `BF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      setStaleItems([]);
      checkout = await prepareCheckout();
      const intent = await api.post("/orders/checkout-intent", {
        items: checkout.items,
        payment_ref: paymentReference,
        address: `${form.address}, ${form.city}, ${form.state}`,
        city: form.city,
        state: form.state,
        latitude: form.latitude,
        longitude: form.longitude,
        zone_id: checkout.zone_id || selectedZone?.zone_id || "ZONE001",
        delivery_fee: (checkout.delivery_fee !== undefined && checkout.delivery_fee !== null && !isNaN(Number(checkout.delivery_fee)))
          ? Number(checkout.delivery_fee)
          : ((selectedZone?.delivery_fee !== undefined && selectedZone?.delivery_fee !== null && !isNaN(Number(selectedZone.delivery_fee))) ? Number(selectedZone.delivery_fee) : 1000),
        coupon_code: appliedCoupon?.code || undefined,
      });
      checkout = { ...checkout, intentId: intent.data.intentId, total: Number(intent.data.total) };
      localStorage.setItem("bems_pending_checkout", JSON.stringify({
        intentId: checkout.intentId,
        paymentRef: paymentReference,
      }));
    } catch (cartErr) {
      const displayMsg = cartErr?.response?.data?.message || cartErr?.message || "Could not prepare checkout.";
      setError(displayMsg);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    if (!monnifyLoaded || !window.MonnifySDK) {
      setError("Payment gateway is initializing. Please choose Cash on Delivery or refresh.");
      return;
    }

    setError(null);
    setLoading(true);

    const finalizeOrderAfterPayment = async (transactionReference, merchantPaymentRef) => {
      const primaryRef = transactionReference || merchantPaymentRef;
      if (!primaryRef || finalizingReference.current === primaryRef) return;
      finalizingReference.current = primaryRef;
      localStorage.setItem("bems_pending_payment_ref", primaryRef);
      try {
        const orderId = await createOrder(primaryRef, checkout, merchantPaymentRef || paymentReference);
        clearCart();
        localStorage.removeItem("bems_pending_payment_ref");
        localStorage.removeItem("bems_pending_checkout");
        setTimeout(() => {
          setLoading(false);
          navigate("/order-confirmed", { state: { orderId, reference: primaryRef } });
        }, 400);
      } catch (orderErr) {
        console.error("Order creation after payment failed:", orderErr);
        setLoading(false);
        const detail = orderErr?.response?.data?.message || orderErr.message;
        setError(
          `Payment received (ref: ${primaryRef}) but finalizing order encountered: ${detail}. ` +
          `Your payment is secure. Please contact customer support with this reference.`,
        );
        setPaymentRecoveryAvailable(true);
      }
    };

    const activeApiKey = monnifyConfig.apiKey || MONNIFY_API_KEY;
    const activeContractCode = monnifyConfig.contractCode || MONNIFY_CONTRACT_CODE;
    if (!activeApiKey || !activeContractCode) {
      setLoading(false);
      setError("Online payment gateway is not configured yet. Please choose Cash on Delivery or contact support.");
      return;
    }

    try {
      // Prefer server-side Monnify hosted initialization (most reliable across all domains/browsers)
      try {
        const initRes = await api.post("/payments/initialize", {
          amount: checkout.total,
          customerEmail: form.email?.trim() || user?.email,
          customerName: form.fullName?.trim() || user?.name || "Valued Customer",
          customerPhone: form.phone?.replace(/\s+/g, "") || user?.phone || "",
          paymentReference,
          paymentDescription: "BemsFarms Direct Farm Checkout",
          redirectUrl: `${window.location.origin}/checkout`,
        });
        const hostedUrl = initRes.data?.checkoutUrl || initRes.data?.responseBody?.checkoutUrl;
        if (hostedUrl) {
          window.location.href = hostedUrl;
          return;
        }
      } catch (serverInitErr) {
        console.warn("Server Monnify init fallback to inline SDK:", serverInitErr?.message);
      }

      window.MonnifySDK.initialize({
        amount: checkout.total,
        currency: "NGN",
        reference: paymentReference,
        customerName: form.fullName?.trim() || user?.name || "Valued Customer",
        customerFullName: form.fullName?.trim() || user?.name || "Valued Customer",
        customerEmail: form.email?.trim() || user?.email,
        customerMobileNumber: form.phone?.replace(/\s+/g, "") || user?.phone || "",
        apiKey: activeApiKey,
        contractCode: activeContractCode,
        isTestMode: Boolean(monnifyConfig.isTest),
        paymentDescription: "BemsFarms Direct Farm Checkout",
        paymentMethods: ["CARD", "ACCOUNT_TRANSFER", "USSD"],
        onLoadStart: () => console.log("Monnify modal opened"),
        onComplete: (response) => {
          if (response.paymentStatus !== "PAID" && response.status !== "SUCCESS") {
            setLoading(false);
            setError("Payment was not completed. Please try again or choose Cash on Delivery.");
            return;
          }
          const txRef = response.transactionReference || response.paymentReference || paymentReference;
          const payRef = response.paymentReference || paymentReference;
          finalizeOrderAfterPayment(txRef, payRef);
        },
        onClose: () => {
          setLoading(false);
          setError("Payment modal closed. You can retry or choose Cash on Delivery.");
        },
      });
    } catch (mfErr) {
      console.error("Monnify init error:", mfErr);
      setLoading(false);
      setError("Could not launch secure payment gateway. Please try Cash on Delivery.");
    }
  };

  // Cash on Delivery Execution
  const handleCOD = async (e) => {
    e.preventDefault();
    if (!codEnabled) {
      setError("Cash on Delivery is currently disabled by store management. Please select online payment (Card / Transfer).");
      setPayMethod("monnify");
      return;
    }
    const validationErr = validateForm();
    if (validationErr) {
      setError(validationErr);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    setLoading(true);
    setError(null);
    setStaleItems([]);
    try {
      const checkout = await prepareCheckout();
      const orderId = await createOrder(undefined, checkout);
      clearCart();
      navigate("/order-confirmed", {
        state: { orderId, paymentMethod: "COD" },
      });
    } catch (codErr) {
      console.error("COD order error:", codErr);
      const detail = codErr?.response?.data?.message || codErr.message;
      setError(detail || "Failed to place order. Please try again.");
      setLoading(false);
    }
  };

  // Customer Dedicated Wallet Checkout Execution — opens Payment PIN popup
  const handleWalletPay = (e) => {
    e.preventDefault();
    const validationErr = validateForm();
    if (validationErr) {
      setError(validationErr);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const availBal = Number(customerWallet?.balance || 0);
    if (customerWallet && availBal + 0.001 < total) {
      setError(null);
      setCopiedNubanInModal(false);
      setInsufficientWalletModalOpen(true);
      return;
    }

    setError(null);
    setStaleItems([]);
    setWalletPin("");
    setWalletConfirmPin("");
    setWalletPinModalError(null);
    setShowWalletPin(false);
    setWalletPinModalOpen(true);
  };

  const handleConfirmWalletPinModal = async (e) => {
    e.preventDefault();
    setWalletPinModalError(null);

    if (!/^\d{4}$/.test(walletPin)) {
      setWalletPinModalError("Please enter a valid 4-digit Payment PIN.");
      return;
    }

    const needsSetup = Boolean(customerWallet && !customerWallet.has_payment_pin);
    if (needsSetup && walletPin !== walletConfirmPin) {
      setWalletPinModalError("Payment PIN and confirmation do not match.");
      return;
    }

    setLoading(true);
    try {
      if (needsSetup) {
        const pinRes = await api.post("/wallet/pin", { pin: walletPin });
        setCustomerWallet((prev) =>
          prev
            ? {
                ...prev,
                has_payment_pin: true,
                payment_pin_set_at: pinRes.data?.payment_pin_set_at || new Date().toISOString(),
              }
            : prev
        );
      }

      const checkout = await prepareCheckout();
      const orderId = await createOrder(undefined, checkout);
      setWalletPin("");
      setWalletConfirmPin("");
      setWalletPinModalOpen(false);
      clearCart();
      navigate("/order-confirmed", {
        state: { orderId, paymentMethod: "WALLET" },
      });
    } catch (walErr) {
      const detail = walErr?.response?.data?.message || walErr.message;
      if (walErr?.response?.status === 402) {
        setWalletPin("");
        setWalletPinModalOpen(false);
        setInsufficientWalletModalOpen(true);
        setLoading(false);
        return;
      }
      if (walErr?.response?.data?.code === "INVALID_PAYMENT_PIN") {
        setWalletPin("");
      }
      setWalletPinModalError(detail || "Wallet payment failed. Please try again.");
      setLoading(false);
    }
  };

  if (!cartItems || cartItems.length === 0) {
    return (
      <PageWrapper>
        <div
          style={{
            minHeight: "75vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "20px",
            padding: "60px 20px",
            backgroundColor: "#FAF8F5",
            textAlign: "center",
          }}
        >
          <div
            style={{
              width: "80px",
              height: "80px",
              borderRadius: "50%",
              backgroundColor: "rgba(20, 60, 45, 0.08)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#143c2d",
            }}
          >
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
          </div>
          <h2
            style={{
              fontFamily: "var(--body-font)",
              fontSize: "24px",
              fontWeight: 800,
              color: "#143c2d",
              margin: 0,
            }}
          >
            Your Basket is Empty
          </h2>
          <p style={{ color: "#6B7280", margin: 0, maxWidth: "380px", fontSize: "15px", lineHeight: "1.5" }}>
            Add 100% stone-free grains, farm-fresh tubers, and premium pantry staples to proceed to checkout.
          </p>
          <button
            onClick={() => navigate("/products")}
            style={{
              padding: "14px 32px",
              background: "#143c2d",
              color: "#FFFFFF",
              border: "none",
              borderRadius: "999px",
              fontWeight: 800,
              fontSize: "14px",
              textTransform: "uppercase",
              letterSpacing: "0.05em",
              cursor: "pointer",
              boxShadow: "0 8px 24px rgba(20,60,45,0.25)",
              transition: "transform 0.15s ease",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.transform = "translateY(-2px)")}
            onMouseLeave={(e) => (e.currentTarget.style.transform = "translateY(0)")}
          >
            Explore Farm Catalog
          </button>
        </div>
      </PageWrapper>
    );
  }

  return (
    <PageWrapper>
      <style>{CHECKOUT_CSS}</style>
      <div className="bf-checkout-wrap">
        {/* Top Header Banner */}
        <div className="bf-checkout-header">
          <div className="bf-checkout-header-inner">
            <div>
              {/* Breadcrumb */}
              <nav
                aria-label="Breadcrumb"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  flexWrap: "nowrap",
                  whiteSpace: "nowrap",
                  gap: "6px",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#9CA3AF",
                  marginBottom: "8px",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                  lineHeight: 1,
                }}
              >
                <Link to="/" style={{ color: "#6B7280", textDecoration: "none", display: "inline-flex", alignItems: "center", lineHeight: 1 }}>Home</Link>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, opacity: 0.7 }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
                <Link to="/cart" style={{ color: "#6B7280", textDecoration: "none", display: "inline-flex", alignItems: "center", lineHeight: 1 }}>Basket</Link>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#9CA3AF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, opacity: 0.7 }}>
                  <polyline points="9 18 15 12 9 6" />
                </svg>
                <span style={{ color: "#143c2d", fontWeight: 700, display: "inline-flex", alignItems: "center", lineHeight: 1 }}>Checkout</span>
              </nav>
              <h1
                style={{
                  fontFamily: "var(--body-font)",
                  fontSize: "clamp(20px, 3.5vw, 26px)",
                  fontWeight: 800,
                  color: "#143c2d",
                  margin: 0,
                  letterSpacing: "-0.01em",
                }}
              >
                Secure Doorstep Checkout
              </h1>
            </div>

            {/* Security Badge */}
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                backgroundColor: "rgba(20, 60, 45, 0.05)",
                border: "1px solid rgba(20, 60, 45, 0.12)",
                padding: "7px 14px",
                borderRadius: "999px",
                color: "#143c2d",
                fontSize: "12px",
                fontWeight: 700,
                alignSelf: "flex-start",
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
              <span>256-Bit SSL Encrypted Checkout</span>
            </div>
          </div>
        </div>

        {/* Progress Tracker Bar */}
        <div className="bf-stepper-wrap">
          <div className="bf-stepper-card">
            <div className="bf-step-item">
              <div className="bf-step-num bf-step-active">1</div>
              <div>
                <p className="bf-step-title">Delivery</p>
                <p className="bf-step-sub">Address & Contact</p>
              </div>
            </div>

            <div className="bf-step-line" />

            <div className="bf-step-item">
              <div className="bf-step-num bf-step-active">2</div>
              <div>
                <p className="bf-step-title">Payment</p>
                <p className="bf-step-sub">Card, Transfer, COD</p>
              </div>
            </div>

            <div className="bf-step-line" />

            <div className="bf-step-item" style={{ opacity: 0.65 }}>
              <div className="bf-step-num bf-step-inactive">3</div>
              <div>
                <p className="bf-step-title" style={{ color: "#4B5563" }}>Confirm</p>
                <p className="bf-step-sub">Track Dispatch</p>
              </div>
            </div>
          </div>
        </div>

        {/* Main Content Layout */}
        <div className="bf-checkout-main">
          {/* Error Banner */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                style={{
                  backgroundColor: "#FEF2F2",
                  border: "1px solid #FCA5A5",
                  borderRadius: "14px",
                  padding: "16px 20px",
                  marginBottom: "24px",
                  color: "#991B1B",
                  fontSize: "14px",
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "12px",
                  boxShadow: "0 4px 12px rgba(239, 68, 68, 0.08)",
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: "2px" }}>
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" y1="8" x2="12" y2="12" />
                  <line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <div style={{ flex: 1 }}>
                  <p style={{ margin: 0, fontWeight: 700 }}>Action Required</p>
                  <p style={{ margin: "4px 0 0", lineHeight: "1.4" }}>{error}</p>
                  {staleItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        staleItems.forEach((stale) => removeFromCart(stale.id));
                        setStaleItems([]);
                        setError(null);
                      }}
                      style={{
                        marginTop: "10px",
                        background: "#DC2626",
                        color: "#FFFFFF",
                        border: "none",
                        padding: "7px 14px",
                        borderRadius: "8px",
                        fontSize: "13px",
                        fontWeight: 600,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                      }}
                    >
                      Remove Unavailable {staleItems.length === 1 ? "Item" : "Items"} from Basket
                    </button>
                  )}
                  {paymentRecoveryAvailable && (
                    <button
                      type="button"
                      onClick={() => navigate("/payment-recovery")}
                      style={{
                        marginTop: "8px",
                        background: "#991B1B",
                        color: "white",
                        border: "none",
                        padding: "6px 14px",
                        borderRadius: "8px",
                        fontSize: "12px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      Recover & Verify Payment
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setError(null)}
                  style={{
                    background: "transparent",
                    border: "none",
                    color: "#991B1B",
                    cursor: "pointer",
                    padding: "4px",
                    fontSize: "18px",
                    fontWeight: 700,
                  }}
                  aria-label="Dismiss error"
                >
                  ✕
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Mobile Order Summary Collapsible (Available at top of mobile checkout for convenience) */}
          <div className="md:hidden mb-4">
            <button
              type="button"
              onClick={() => setShowMobileSummary((prev) => !prev)}
              style={{
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                backgroundColor: "#FFFFFF",
                border: "1px solid rgba(20, 60, 45, 0.12)",
                borderRadius: "14px",
                padding: "12px 14px",
                cursor: "pointer",
                boxShadow: "0 2px 8px rgba(0,0,0,0.02)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <svg width="18" height="18" fill="none" stroke="#143c2d" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 10-7.5 0v4.5m11.356-1.993l1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 01-1.12-1.243l1.264-12A1.125 1.125 0 015.513 7.5h12.974c.576 0 1.059.435 1.119 1.007zM8.625 10.5a.375.375 0 11-.75 0 .375.375 0 01.75 0zm7.5 0a.375.375 0 11-.75 0 .375.375 0 01.75 0z" />
                </svg>
                <span style={{ fontSize: "13px", fontWeight: 700, color: "#143c2d" }}>
                  {showMobileSummary ? "Hide Order Summary" : "Show Order Summary"} ({cartItems.length} {cartItems.length === 1 ? "item" : "items"})
                </span>
                <span style={{ fontSize: "11px", color: "#6B7280" }}>{showMobileSummary ? "▲" : "▼"}</span>
              </div>
              <span style={{ fontSize: "16px", fontWeight: 900, color: "#143c2d" }}>
                ₦{total.toLocaleString()}
              </span>
            </button>

            <AnimatePresence>
              {showMobileSummary && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  style={{ overflow: "hidden" }}
                >
                  <div style={{ marginTop: "8px", backgroundColor: "#FFFFFF", border: "1px solid rgba(20, 60, 45, 0.08)", borderRadius: "14px", padding: "14px" }}>
                    {/* Quick list of items */}
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxHeight: "200px", overflowY: "auto", marginBottom: "12px" }}>
                      {cartItems.map(({ product, quantity }) => (
                        <div key={product.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", fontSize: "12px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: 1 }}>
                            <span style={{ fontWeight: 800, color: "#143c2d", backgroundColor: "#F3F4F6", padding: "2px 6px", borderRadius: "6px", flexShrink: 0 }}>{quantity}x</span>
                            <span style={{ color: "#374151", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{product.name}</span>
                          </div>
                          <span style={{ fontWeight: 700, color: "#111827", flexShrink: 0 }}>
                            ₦{(getNairaPrice(product.price) * quantity).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div style={{ borderTop: "1px solid #F3F4F6", paddingTop: "10px", display: "flex", flexDirection: "column", gap: "6px", fontSize: "12px" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "#6B7280" }}>
                        <span>Subtotal</span>
                        <span style={{ whiteSpace: "nowrap", flexShrink: 0, fontWeight: 600 }}>₦{cartSubtotal.toLocaleString()}</span>
                      </div>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "8px", color: "#6B7280" }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px", minWidth: 0, flex: 1 }}>
                          <span>Delivery</span>
                          {selectedZone?.zone_name && (
                            <span style={{ fontSize: "10px", fontWeight: 700, padding: "1px 6px", borderRadius: "4px", backgroundColor: "#E8F5E9", color: "#1B5E20", wordBreak: "break-word" }}>
                              {selectedZone.zone_name}
                            </span>
                          )}
                        </div>
                        <span style={{ whiteSpace: "nowrap", flexShrink: 0, fontWeight: 600, marginLeft: "8px" }}>₦{DELIVERY.toLocaleString()}</span>
                      </div>
                      {discount > 0 && (
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", color: "#143c2d", fontWeight: 700 }}>
                          <span>Discount ({appliedCoupon?.code})</span>
                          <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>-₦{discount.toLocaleString()}</span>
                        </div>
                      )}
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontWeight: 800, color: "#111827", fontSize: "14px", borderTop: "1px dashed #E5E7EB", paddingTop: "8px", marginTop: "4px" }}>
                        <span>Total Due</span>
                        <span style={{ color: "#143c2d", whiteSpace: "nowrap", flexShrink: 0 }}>₦{total.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="bf-checkout-grid">
            {/* Left Column: Form & Steps */}
            <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
              {/* STEP 1: Delivery Details Card */}
              <div className="bf-checkout-card">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "20px", borderBottom: "1px solid #F3F4F6", paddingBottom: "16px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "10px",
                        backgroundColor: "#143c2d",
                        color: "#FFFFFF",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        fontWeight: 800,
                        fontSize: "14px",
                      }}
                    >
                      1
                    </div>
                    <div>
                      <h2 style={{ fontFamily: "var(--body-font)", fontSize: "17px", fontWeight: 800, color: "#143c2d", margin: 0 }}>
                        Delivery Address
                      </h2>
                      <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#6B7280" }}>
                        Where should our farm dispatch deliver your order?
                      </p>
                    </div>
                  </div>
                </div>

                {/* Saved Address Selector for Logged In Customer */}
                {user && savedAddresses.length > 0 && (
                  <div style={{ marginBottom: "24px" }}>
                    <div
                      style={{
                        display: "flex",
                        backgroundColor: "#F3F4F6",
                        borderRadius: "12px",
                        padding: "4px",
                        marginBottom: "16px",
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const def = savedAddresses.find((a) => a.id === selectedAddressId) || savedAddresses.find((a) => a.is_default) || savedAddresses[0];
                          handleSelectSavedAddress(def);
                        }}
                        style={{
                          flex: 1,
                          padding: "9px 14px",
                          borderRadius: "9px",
                          border: "none",
                          backgroundColor: deliveryMode === "saved" ? "#FFFFFF" : "transparent",
                          color: deliveryMode === "saved" ? "#143c2d" : "#6B7280",
                          fontWeight: 700,
                          fontSize: "13px",
                          cursor: "pointer",
                          boxShadow: deliveryMode === "saved" ? "0 2px 6px rgba(0,0,0,0.06)" : "none",
                          transition: "all 0.15s ease",
                        }}
                      >
                        Saved Delivery Address ({savedAddresses.length})
                      </button>

                      <button
                        type="button"
                        onClick={handleUseCustomAddress}
                        style={{
                          flex: 1,
                          padding: "9px 14px",
                          borderRadius: "9px",
                          border: "none",
                          backgroundColor: deliveryMode === "custom" ? "#FFFFFF" : "transparent",
                          color: deliveryMode === "custom" ? "#143c2d" : "#6B7280",
                          fontWeight: 700,
                          fontSize: "13px",
                          cursor: "pointer",
                          boxShadow: deliveryMode === "custom" ? "0 2px 6px rgba(0,0,0,0.06)" : "none",
                          transition: "all 0.15s ease",
                        }}
                      >
                        Deliver to Another Location
                      </button>
                    </div>

                    {deliveryMode === "saved" && (
                      <div style={{ display: "grid", gap: "10px", marginBottom: "8px" }}>
                        {savedAddresses.map((addr) => {
                          const isSelected = selectedAddressId === addr.id;
                          return (
                            <div
                              key={addr.id}
                              onClick={() => handleSelectSavedAddress(addr)}
                              style={{
                                border: isSelected ? "2px solid #143c2d" : "1px solid #E5E7EB",
                                backgroundColor: isSelected ? "#F4F9F5" : "#FFFFFF",
                                borderRadius: "14px",
                                padding: "16px",
                                cursor: "pointer",
                                transition: "all 0.15s ease",
                                display: "flex",
                                alignItems: "flex-start",
                                gap: "14px",
                              }}
                            >
                              <div
                                style={{
                                  width: "20px",
                                  height: "20px",
                                  borderRadius: "50%",
                                  border: isSelected ? "6px solid #143c2d" : "2px solid #D1D5DB",
                                  backgroundColor: "#FFFFFF",
                                  flexShrink: 0,
                                  marginTop: "2px",
                                  transition: "all 0.15s",
                                }}
                              />
                              <div style={{ flex: 1 }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                  <span style={{ fontWeight: 800, fontSize: "14px", color: "#111827" }}>
                                    {addr.label || "Address"}
                                  </span>
                                  {addr.is_default && (
                                    <span style={{ backgroundColor: "#E8F5E9", color: "#1B4332", fontSize: "10px", fontWeight: 800, padding: "2px 8px", borderRadius: "20px", textTransform: "uppercase" }}>
                                      Permanent Default
                                    </span>
                                  )}
                                </div>
                                <p style={{ fontSize: "13px", color: "#374151", margin: "4px 0 0", lineHeight: "1.4" }}>
                                  {addr.street_address}, {addr.city}, {addr.state}
                                </p>
                                <p style={{ fontSize: "12px", color: "#6B7280", margin: "4px 0 0" }}>
                                  Recipient: <strong style={{ color: "#111827" }}>{addr.receiver_name}</strong> · Phone: <strong style={{ color: "#111827" }}>{addr.receiver_phone}</strong>
                                </p>
                                {addr.latitude && addr.longitude ? (
                                  <div style={{ marginTop: "6px" }}>
                                    <span style={{ backgroundColor: "#DCFCE7", color: "#166534", fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "12px", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                      <span>📍</span><span>GPS Verified Coordinates</span>
                                    </span>
                                  </div>
                                ) : (
                                  <div style={{ marginTop: "6px" }}>
                                    <span style={{ backgroundColor: "#FEF3C7", color: "#92400E", fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "12px", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                                      <span>⚠️</span><span>Unverified Location</span>
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Form Fields */}
                <div style={{ display: "grid", gap: "16px" }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "16px" }}>
                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#374151", marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        Recipient Full Name *
                      </label>
                      <input
                        style={{
                          width: "100%",
                          padding: "12px 14px",
                          border: "1px solid #D1D5DB",
                          borderRadius: "12px",
                          fontSize: "14px",
                          fontFamily: "var(--body-font)",
                          outline: "none",
                          backgroundColor: "#FFFFFF",
                          boxSizing: "border-box",
                        }}
                        value={form.fullName}
                        onChange={setField("fullName")}
                        placeholder="e.g. Esther Adeleke"
                        disabled={loading}
                        onFocus={(e) => (e.currentTarget.style.borderColor = "#143c2d")}
                        onBlur={(e) => (e.currentTarget.style.borderColor = "#D1D5DB")}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#374151", marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        Email Address *
                      </label>
                      <input
                        style={{
                          width: "100%",
                          padding: "12px 14px",
                          border: "1px solid #D1D5DB",
                          borderRadius: "12px",
                          fontSize: "14px",
                          fontFamily: "var(--body-font)",
                          outline: "none",
                          backgroundColor: "#FFFFFF",
                          boxSizing: "border-box",
                        }}
                        type="email"
                        value={form.email}
                        onChange={setField("email")}
                        placeholder="esther@example.com"
                        disabled={loading}
                        onFocus={(e) => (e.currentTarget.style.borderColor = "#143c2d")}
                        onBlur={(e) => (e.currentTarget.style.borderColor = "#D1D5DB")}
                      />
                    </div>
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#374151", marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      Phone Number (For Dispatch Rider) *
                    </label>
                    <input
                      style={{
                        width: "100%",
                        padding: "12px 14px",
                        border: "1px solid #D1D5DB",
                        borderRadius: "12px",
                        fontSize: "14px",
                        fontFamily: "var(--body-font)",
                        outline: "none",
                        backgroundColor: "#FFFFFF",
                        boxSizing: "border-box",
                      }}
                      type="tel"
                      value={form.phone}
                      onChange={setField("phone")}
                      placeholder="+234 800 000 0000"
                      disabled={loading}
                      onFocus={(e) => (e.currentTarget.style.borderColor = "#143c2d")}
                      onBlur={(e) => (e.currentTarget.style.borderColor = "#D1D5DB")}
                    />
                  </div>

                  <div>
                    <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#374151", marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                      Street Address & Landmarks *
                    </label>
                    <AddressAutocomplete
                      value={form.address}
                      onChange={setField("address")}
                      initialLat={form.latitude}
                      initialLng={form.longitude}
                      autoTriggerPin={true}
                      onPlaceSelected={(place) => {
                        const matchedState = normalizeNigerianState(place.state);
                        const autoPostal = place.postal_code || place.postcode || resolveNigerianPostalCode(matchedState || place.state, place.city || place.lga, "", place.address);
                        setForm((prev) => ({
                          ...prev,
                          // Keep customer's typed address verbatim
                          address: (prev.address && prev.address.trim().length >= 3) ? prev.address : (place.address || prev.address),
                          city: place.city || place.lga || prev.city,
                          state: matchedState || prev.state,
                          postalCode: autoPostal || "440221",
                          latitude: place.latitude,
                          longitude: place.longitude,
                        }));
                        if (place.zone_id || place.delivery_fee) {
                          setSelectedZone({
                            zone_id: place.zone_id || "ZONE001",
                            zone_name: place.zone_name || "Standard Delivery Zone",
                            delivery_fee: Number(place.delivery_fee) || 1000,
                            estimated_eta: place.estimated_delivery_time || "30–60 mins",
                          });
                        } else if (place.latitude && place.longitude) {
                          resolveDeliveryZone(place.latitude, place.longitude, place.address, place.city, matchedState || place.state);
                        }
                      }}
                      placeholder="Plot 14 Admiralty Way, Lekki Phase 1, Opposite Hub"
                      className=""
                      style={{
                        width: "100%",
                        padding: "12px 14px",
                        border: "1px solid #D1D5DB",
                        borderRadius: "12px",
                        fontSize: "14px",
                        fontFamily: "var(--body-font)",
                        outline: "none",
                        backgroundColor: "#FFFFFF",
                        boxSizing: "border-box",
                      }}
                      disabled={loading}
                      required
                    />
                  </div>

                  <div className="bf-location-grid">
                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#374151", marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        City / LGA *
                      </label>
                      <input
                        style={{
                          width: "100%",
                          padding: "12px 14px",
                          border: "1px solid #D1D5DB",
                          borderRadius: "12px",
                          fontSize: "14px",
                          fontFamily: "var(--body-font)",
                          outline: "none",
                          backgroundColor: "#FFFFFF",
                          boxSizing: "border-box",
                        }}
                        value={form.city}
                        onChange={setField("city")}
                        placeholder="Ikeja / Lekki / Umuahia"
                        disabled={loading}
                        onFocus={(e) => (e.currentTarget.style.borderColor = "#143c2d")}
                        onBlur={(e) => (e.currentTarget.style.borderColor = "#D1D5DB")}
                      />
                    </div>

                    <div>
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#374151", marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        State *
                      </label>
                      <select
                        style={{
                          width: "100%",
                          padding: "12px 14px",
                          border: "1px solid #D1D5DB",
                          borderRadius: "12px",
                          fontSize: "14px",
                          fontFamily: "var(--body-font)",
                          outline: "none",
                          backgroundColor: "#FFFFFF",
                          cursor: "pointer",
                          boxSizing: "border-box",
                        }}
                        value={form.state}
                        onChange={setField("state")}
                        disabled={loading}
                      >
                        {NIGERIAN_STATES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>

                    <div className="bf-postcode-col">
                      <label style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#374151", marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                        Postal Code
                      </label>
                      <input
                        style={{
                          width: "100%",
                          padding: "12px 14px",
                          border: "1px solid #D1D5DB",
                          borderRadius: "12px",
                          fontSize: "14px",
                          fontFamily: "var(--body-font)",
                          outline: "none",
                          backgroundColor: "#FFFFFF",
                          boxSizing: "border-box",
                        }}
                        value={form.postalCode || ""}
                        onChange={setField("postalCode")}
                        placeholder="e.g. 440221"
                        disabled={loading}
                        onFocus={(e) => (e.currentTarget.style.borderColor = "#143c2d")}
                        onBlur={(e) => (e.currentTarget.style.borderColor = "#D1D5DB")}
                      />
                    </div>
                  </div>

                  {user && (deliveryMode === "custom" || savedAddresses.length === 0) && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        backgroundColor: "#F9FAFB",
                        padding: "12px 16px",
                        borderRadius: "12px",
                        marginTop: "4px",
                        border: "1px solid #E5E7EB",
                      }}
                    >
                      <input
                        type="checkbox"
                        id="save_as_default_checkout"
                        checked={saveAsDefault}
                        onChange={(e) => setSaveAsDefault(e.target.checked)}
                        style={{ width: "18px", height: "18px", cursor: "pointer", accentColor: "#143c2d" }}
                      />
                      <label htmlFor="save_as_default_checkout" style={{ fontSize: "13px", color: "#374151", cursor: "pointer", fontWeight: 600 }}>
                        Save as my permanent default delivery address in profile
                      </label>
                    </div>
                  )}
                </div>
              </div>

              {/* STEP 2: Payment Method Card */}
              <div className="bf-checkout-card">
                <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "20px", borderBottom: "1px solid #F3F4F6", paddingBottom: "16px" }}>
                  <div
                    style={{
                      width: "32px",
                      height: "32px",
                      borderRadius: "10px",
                      backgroundColor: "#143c2d",
                      color: "#FFFFFF",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontWeight: 800,
                      fontSize: "14px",
                    }}
                  >
                    2
                  </div>
                  <div>
                    <h2 style={{ fontFamily: "var(--body-font)", fontSize: "17px", fontWeight: 800, color: "#143c2d", margin: 0 }}>
                      Payment Method
                    </h2>
                    <p style={{ margin: "2px 0 0", fontSize: "12px", color: "#6B7280" }}>
                      Choose your preferred method of payment
                    </p>
                  </div>
                </div>

                <div style={{ display: "grid", gap: "12px", marginBottom: "24px" }}>
                  {/* Option 1: Monnify */}
                  <div
                    onClick={() => setPayMethod("monnify")}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "14px",
                      padding: "16px 20px",
                      borderRadius: "16px",
                      cursor: "pointer",
                      border: payMethod === "monnify" ? "2px solid #143c2d" : "1px solid #E5E7EB",
                      backgroundColor: payMethod === "monnify" ? "#F4F9F5" : "#FFFFFF",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                      <div
                        style={{
                          width: "20px",
                          height: "20px",
                          borderRadius: "50%",
                          border: payMethod === "monnify" ? "6px solid #143c2d" : "2px solid #D1D5DB",
                          backgroundColor: "#FFFFFF",
                          flexShrink: 0,
                          transition: "all 0.15s",
                        }}
                      />
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <p style={{ margin: 0, fontSize: "14px", fontWeight: 800, color: "#111827" }}>
                            Cards / Instant Bank Transfer / USSD
                          </p>
                          <span style={{ backgroundColor: "#E8F5E9", color: "#1B4332", fontSize: "10px", fontWeight: 800, padding: "2px 8px", borderRadius: "12px" }}>
                            Instant
                          </span>
                        </div>
                        <p style={{ margin: "3px 0 0", fontSize: "12px", color: "#6B7280" }}>
                          Visa, Mastercard, Verve, Instant Account Transfer & USSD
                        </p>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: "4px", color: "#6B7280" }}>
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
                        <line x1="1" y1="10" x2="23" y2="10" />
                      </svg>
                    </div>
                  </div>

                  {/* Option 2: Cash on Delivery */}
                  {codEnabled ? (
                    <div
                      onClick={() => setPayMethod("cod")}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "14px",
                        padding: "16px 20px",
                        borderRadius: "16px",
                        cursor: "pointer",
                        border: payMethod === "cod" ? "2px solid #143c2d" : "1px solid #E5E7EB",
                        backgroundColor: payMethod === "cod" ? "#F4F9F5" : "#FFFFFF",
                        transition: "all 0.15s ease",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                        <div
                          style={{
                            width: "20px",
                            height: "20px",
                            borderRadius: "50%",
                            border: payMethod === "cod" ? "6px solid #143c2d" : "2px solid #D1D5DB",
                            backgroundColor: "#FFFFFF",
                            flexShrink: 0,
                            transition: "all 0.15s",
                          }}
                        />
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <p style={{ margin: 0, fontSize: "14px", fontWeight: 800, color: "#111827" }}>
                              Cash on Delivery / POS
                            </p>
                            <span style={{ backgroundColor: "#F3F4F6", color: "#4B5563", fontSize: "10px", fontWeight: 800, padding: "2px 8px", borderRadius: "12px" }}>
                              Pay at Doorstep
                            </span>
                          </div>
                          <p style={{ margin: "3px 0 0", fontSize: "12px", color: "#6B7280" }}>
                            Pay with cash or card swipe when your farm groceries arrive
                          </p>
                        </div>
                      </div>

                      <div style={{ color: "#6B7280" }}>
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                          <rect x="2" y="6" width="20" height="12" rx="2" />
                          <circle cx="12" cy="12" r="2" />
                          <path d="M6 12h.01M18 12h.01" />
                        </svg>
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "14px",
                        padding: "14px 18px",
                        borderRadius: "16px",
                        backgroundColor: "#F9FAFB",
                        border: "1px dashed #D1D5DB",
                        opacity: 0.75,
                        cursor: "not-allowed",
                      }}
                      title="Cash on Delivery is currently disabled by store management"
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <div style={{ color: "#9CA3AF" }}>
                          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
                          </svg>
                        </div>
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                            <p style={{ margin: 0, fontSize: "13px", fontWeight: 700, color: "#6B7280" }}>
                              Cash on Delivery (Unavailable)
                            </p>
                            <span style={{ backgroundColor: "#FEE2E2", color: "#B91C1C", fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "12px" }}>
                              Disabled
                            </span>
                          </div>
                          <p style={{ margin: "2px 0 0", fontSize: "11px", color: "#9CA3AF" }}>
                            Store doorstep payment is currently disabled. Please pay online via Card/Transfer.
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Option 3: Dedicated Bems Wallet */}
                  {user && (
                    <div
                      onClick={() => setPayMethod("wallet")}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "14px",
                        padding: "16px 20px",
                        borderRadius: "16px",
                        cursor: "pointer",
                        border: payMethod === "wallet" ? "2px solid #143c2d" : "1px solid #E5E7EB",
                        backgroundColor: payMethod === "wallet" ? "#F4F9F5" : "#FFFFFF",
                        transition: "all 0.15s ease",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                        <div
                          style={{
                            width: "20px",
                            height: "20px",
                            borderRadius: "50%",
                            border: payMethod === "wallet" ? "6px solid #143c2d" : "2px solid #D1D5DB",
                            backgroundColor: "#FFFFFF",
                            flexShrink: 0,
                            transition: "all 0.15s",
                          }}
                        />
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                            <p style={{ margin: 0, fontSize: "14px", fontWeight: 800, color: "#111827" }}>
                              Pay with Bems Wallet
                            </p>
                            <span style={{ backgroundColor: "#E8F5E9", color: "#1B4332", fontSize: "10px", fontWeight: 800, padding: "2px 8px", borderRadius: "12px" }}>
                              Bal: ₦{Number(customerWallet?.balance || 0).toLocaleString()}
                            </span>
                          </div>
                          <p style={{ margin: "3px 0 0", fontSize: "12px", color: "#6B7280" }}>
                            {customerWallet?.account_number
                              ? `Dedicated Account: ${customerWallet.bank_name || "Bank"} · ${customerWallet.account_number}`
                              : "Instant checkout from your funded BemsFarms wallet"}
                          </p>
                        </div>
                      </div>
                      {customerWallet?.account_number && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigator.clipboard?.writeText(customerWallet.account_number);
                            setCopiedWalletAccount(true);
                            setTimeout(() => setCopiedWalletAccount(false), 2000);
                          }}
                          title="Copy Dedicated Wallet Account Number"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            padding: "6px 11px",
                            borderRadius: "10px",
                            border: copiedWalletAccount ? "1px solid #1B4332" : "1px solid #D1FAE5",
                            backgroundColor: copiedWalletAccount ? "#1B4332" : "#E8F5E9",
                            color: copiedWalletAccount ? "#FFFFFF" : "#1B4332",
                            fontSize: "11px",
                            fontWeight: 700,
                            cursor: "pointer",
                            whiteSpace: "nowrap",
                            flexShrink: 0,
                            transition: "all 0.15s ease",
                          }}
                        >
                          {copiedWalletAccount ? (
                            <>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="20 6 9 17 4 12" />
                              </svg>
                              <span>Copied!</span>
                            </>
                          ) : (
                            <>
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                              </svg>
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Submit Action Button */}
                <motion.button
                  whileTap={{ scale: loading ? 1 : 0.98 }}
                  onClick={
                    payMethod === "monnify"
                      ? handleMonnify
                      : payMethod === "wallet"
                      ? handleWalletPay
                      : handleCOD
                  }
                  disabled={loading}
                  style={{
                    width: "100%",
                    padding: "16px 24px",
                    borderRadius: "14px",
                    border: "none",
                    background: loading
                      ? "#9CA3AF"
                      : "linear-gradient(135deg, #143c2d 0%, #1e5a44 100%)",
                    color: "#FFFFFF",
                    fontWeight: 800,
                    fontSize: "16px",
                    cursor: loading ? "not-allowed" : "pointer",
                    boxShadow: loading ? "none" : "0 8px 24px rgba(20,60,45,0.25)",
                    transition: "all 0.2s ease",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "10px",
                  }}
                >
                  {loading ? (
                    <>
                      <motion.span
                        animate={{ rotate: 360 }}
                        transition={{ duration: 0.8, repeat: Infinity, ease: "linear" }}
                        style={{ display: "inline-block", width: "18px", height: "18px", border: "2px solid #FFFFFF", borderTopColor: "transparent", borderRadius: "50%" }}
                      />
                      <span>Processing Order...</span>
                    </>
                  ) : payMethod === "monnify" ? (
                    <>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                      </svg>
                      <span>Pay ₦{total.toLocaleString()} Securely</span>
                    </>
                  ) : payMethod === "wallet" ? (
                    <>
                      <span>Pay ₦{total.toLocaleString()} from Wallet</span>
                    </>
                  ) : (
                    <>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                        <polyline points="22 4 12 14.01 9 11.01" />
                      </svg>
                      <span>Confirm Order · ₦{total.toLocaleString()} (Cash on Delivery)</span>
                    </>
                  )}
                </motion.button>

                <p style={{ textAlign: "center", fontSize: "12px", color: "#9CA3AF", marginTop: "14px", marginBottom: 0 }}>
                  Guaranteed safe checkout · Direct farm packaging & prompt dispatch
                </p>
              </div>
            </div>

            {/* Right Column: Order Summary Card */}
            <div style={{ position: "sticky", top: "24px" }}>
              <div className="bf-checkout-card">
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "18px", borderBottom: "1px solid #F3F4F6", paddingBottom: "12px" }}>
                  <h2 style={{ fontFamily: "var(--body-font)", fontSize: "17px", fontWeight: 800, color: "#143c2d", margin: 0 }}>
                    Order Summary
                  </h2>
                  <span style={{ fontSize: "12px", fontWeight: 700, color: "#6B7280", backgroundColor: "#F3F4F6", padding: "3px 10px", borderRadius: "12px" }}>
                    {cartItems.length} {cartItems.length === 1 ? "Item" : "Items"}
                  </span>
                </div>

                {/* Items List */}
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: "12px",
                    marginBottom: "20px",
                    maxHeight: "280px",
                    overflowY: "auto",
                    paddingRight: "4px",
                  }}
                >
                  {cartItems.map((entry, idx) => {
                    const unitPrice = getNairaPrice(entry.product.price);
                    const linePrice = unitPrice * entry.quantity;
                    return (
                      <div
                        key={`${entry.product.id}-${idx}`}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "12px",
                          paddingBottom: "12px",
                          borderBottom: "1px solid #F9FAFB",
                        }}
                      >
                        {/* Thumbnail */}
                        <div
                          style={{
                            width: "52px",
                            height: "52px",
                            minWidth: "52px",
                            borderRadius: "10px",
                            overflow: "hidden",
                            backgroundColor: "#F3F4F6",
                            border: "1px solid #E5E7EB",
                            position: "relative",
                          }}
                        >
                          <img
                            src={getProductImage(entry.product)}
                            alt={entry.product.name}
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = "/hero_food_4.jpg";
                            }}
                          />
                        </div>

                        {/* Details */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <p
                            style={{
                              margin: 0,
                              fontSize: "13px",
                              fontWeight: 700,
                              color: "#111827",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {entry.product.name}
                          </p>
                          <p style={{ margin: "2px 0 0", fontSize: "11px", color: "#6B7280" }}>
                            Qty: <strong style={{ color: "#374151" }}>{entry.quantity}</strong> {entry.product.unit ? `· ${entry.product.unit}` : ""}
                          </p>
                        </div>

                        {/* Price */}
                        <span style={{ fontSize: "14px", fontWeight: 800, color: "#143c2d", flexShrink: 0 }}>
                          ₦{linePrice.toLocaleString()}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Coupon Code Section */}
                <div style={{ marginBottom: "18px", borderTop: "1px solid #F3F4F6", paddingTop: "16px" }}>
                  {appliedCoupon ? (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        backgroundColor: "#F4F9F5",
                        border: "1px solid rgba(20, 60, 45, 0.15)",
                        borderRadius: "10px",
                        padding: "8px 12px",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#143c2d" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span style={{ fontSize: "12px", fontWeight: 700, color: "#143c2d" }}>
                          Coupon Applied: <strong>{appliedCoupon.code}</strong> (-₦{discount.toLocaleString()})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={handleRemoveCoupon}
                        style={{
                          background: "transparent",
                          border: "none",
                          color: "#EF4444",
                          fontSize: "11px",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleApplyCoupon} style={{ display: "flex", gap: "8px" }}>
                      <input
                        type="text"
                        value={couponInput}
                        onChange={(e) => setCouponInput(e.target.value)}
                        placeholder="Discount Coupon Code"
                        style={{
                          flex: 1,
                          padding: "10px 12px",
                          border: "1px solid #D1D5DB",
                          borderRadius: "10px",
                          fontSize: "16px",
                          fontFamily: "var(--body-font)",
                          outline: "none",
                          textTransform: "uppercase",
                        }}
                        onFocus={(e) => (e.currentTarget.style.borderColor = "#143c2d")}
                        onBlur={(e) => (e.currentTarget.style.borderColor = "#D1D5DB")}
                      />
                      <button
                        type="submit"
                        disabled={couponLoading || !couponInput.trim()}
                        style={{
                          padding: "10px 16px",
                          backgroundColor: "#143c2d",
                          color: "#FFFFFF",
                          border: "none",
                          borderRadius: "10px",
                          fontSize: "12px",
                          fontWeight: 800,
                          cursor: couponLoading || !couponInput.trim() ? "not-allowed" : "pointer",
                          opacity: couponLoading || !couponInput.trim() ? 0.6 : 1,
                        }}
                      >
                        {couponLoading ? "..." : "Apply"}
                      </button>
                    </form>
                  )}
                  {couponError && (
                    <p style={{ margin: "6px 0 0", fontSize: "11px", color: "#EF4444", fontWeight: 600 }}>
                      {couponError}
                    </p>
                  )}
                </div>

                {/* Financial Breakdown */}
                <div
                  style={{
                    borderTop: "1px solid #F3F4F6",
                    paddingTop: "16px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "10px",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                    <span style={{ fontSize: "13px", color: "#6B7280" }}>Farm Produce Subtotal</span>
                    <span style={{ fontSize: "14px", color: "#111827", fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}>
                      ₦{cartSubtotal.toLocaleString()}
                    </span>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "10px" }}>
                    <div style={{ display: "flex", flexDirection: "column", minWidth: 0, flex: 1, gap: "4px" }}>
                      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" }}>
                        <span style={{ fontSize: "13px", color: "#6B7280", fontWeight: 600, whiteSpace: "nowrap" }}>Doorstep Delivery</span>
                        {selectedZone?.zone_name && (
                          <span style={{
                            fontSize: "11px",
                            fontWeight: 700,
                            padding: "2px 7px",
                            borderRadius: "6px",
                            backgroundColor: "#E8F5E9",
                            color: "#1B5E20",
                            lineHeight: "1.3",
                            display: "inline-block",
                            maxWidth: "100%",
                            wordBreak: "break-word",
                          }}>
                            {selectedZone.zone_name}
                          </span>
                        )}
                      </div>
                      {selectedZone?.estimated_eta && (
                        <span style={{ fontSize: "11px", color: "#9CA3AF" }}>Est. ETA: {selectedZone.estimated_eta}</span>
                      )}
                    </div>
                    <span style={{ fontSize: "14px", color: DELIVERY === 0 ? "#166534" : "#111827", fontWeight: 800, whiteSpace: "nowrap", flexShrink: 0, textAlign: "right", marginLeft: "8px" }}>
                      {DELIVERY === 0 ? "Free (₦0)" : `₦${DELIVERY.toLocaleString()}`}
                    </span>
                  </div>

                  {discount > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                      <span style={{ fontSize: "13px", color: "#143c2d", fontWeight: 700 }}>
                        Discount Savings ({appliedCoupon?.code})
                      </span>
                      <span style={{ fontSize: "14px", color: "#143c2d", fontWeight: 800, whiteSpace: "nowrap", flexShrink: 0 }}>
                        -₦{discount.toLocaleString()}
                      </span>
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                      paddingTop: "14px",
                      marginTop: "4px",
                      borderTop: "2px dashed #E5E7EB",
                    }}
                  >
                    <div>
                      <span style={{ fontSize: "15px", fontWeight: 800, color: "#111827", fontFamily: "var(--body-font)" }}>
                        Total Amount
                      </span>
                      <p style={{ margin: "2px 0 0", fontSize: "11px", color: "#9CA3AF" }}>Including VAT & standard delivery</p>
                    </div>
                    <span style={{ fontSize: "20px", fontWeight: 900, color: "#143c2d", fontFamily: "var(--body-font)", whiteSpace: "nowrap", flexShrink: 0 }}>
                      ₦{total.toLocaleString()}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => navigate("/cart")}
                  style={{
                    width: "100%",
                    marginTop: "18px",
                    padding: "11px",
                    border: "1px solid #D1D5DB",
                    borderRadius: "12px",
                    background: "#FFFFFF",
                    color: "#4B5563",
                    fontSize: "13px",
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    transition: "background-color 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "#F9FAFB")}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "#FFFFFF")}
                >
                  <span>←</span> Return to Basket / Edit Items
                </button>
              </div>

              {/* Trust Badges */}
              <div
                style={{
                  marginTop: "16px",
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "10px",
                }}
              >
                <div
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid rgba(20, 60, 45, 0.08)",
                    borderRadius: "12px",
                    padding: "12px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#143c2d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <div>
                    <p style={{ margin: 0, fontSize: "11px", fontWeight: 800, color: "#143c2d" }}>Farm Fresh</p>
                    <p style={{ margin: 0, fontSize: "10px", color: "#6B7280" }}>100% Quality Guaranteed</p>
                  </div>
                </div>

                <div
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid rgba(20, 60, 45, 0.08)",
                    borderRadius: "12px",
                    padding: "12px",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#143c2d" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
                    <rect x="1" y="3" width="15" height="13" />
                    <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                    <circle cx="5.5" cy="18.5" r="2.5" />
                    <circle cx="18.5" cy="18.5" r="2.5" />
                  </svg>
                  <div>
                    <p style={{ margin: 0, fontSize: "11px", fontWeight: 800, color: "#143c2d" }}>Fast Dispatch</p>
                    <p style={{ margin: 0, fontSize: "10px", color: "#6B7280" }}>Direct to your doorstep</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Insufficient Wallet Balance Popup Modal */}
      <AnimatePresence>
        {insufficientWalletModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setInsufficientWalletModalOpen(false)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 60,
              backgroundColor: "rgba(15, 45, 32, 0.55)",
              backdropFilter: "blur(4px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px",
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: "430px",
                backgroundColor: "#FFFFFF",
                borderRadius: "24px",
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.25)",
                border: "1px solid #E5E7EB",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  background: "linear-gradient(135deg, #143c2d 0%, #1B4332 100%)",
                  padding: "20px 24px",
                  color: "#FFFFFF",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div>
                  <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#FDE68A" }}>
                    Bems Wallet
                  </div>
                  <h3 style={{ margin: "2px 0 0", fontSize: "18px", fontWeight: 900 }}>
                    Insufficient Wallet Balance
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInsufficientWalletModalOpen(false)}
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "10px",
                    border: "1px solid rgba(255,255,255,0.2)",
                    backgroundColor: "rgba(255,255,255,0.1)",
                    color: "#FFFFFF",
                    fontSize: "16px",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  ✕
                </button>
              </div>

              <div style={{ padding: "22px 24px" }}>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr 1fr",
                    gap: "10px",
                    padding: "14px",
                    borderRadius: "14px",
                    backgroundColor: "#FEF2F2",
                    border: "1px solid #FECACA",
                    marginBottom: "16px",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "10px", fontWeight: 700, color: "#6B7280", textTransform: "uppercase" }}>Required</div>
                    <div style={{ fontSize: "14px", fontWeight: 900, color: "#111827", marginTop: "2px" }}>
                      ₦{total.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "10px", fontWeight: 700, color: "#6B7280", textTransform: "uppercase" }}>Available</div>
                    <div style={{ fontSize: "14px", fontWeight: 900, color: "#1B4332", marginTop: "2px" }}>
                      ₦{Number(customerWallet?.balance || 0).toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: "10px", fontWeight: 700, color: "#991B1B", textTransform: "uppercase" }}>Shortfall</div>
                    <div style={{ fontSize: "14px", fontWeight: 900, color: "#DC2626", marginTop: "2px" }}>
                      ₦{Math.max(0, total - Number(customerWallet?.balance || 0)).toLocaleString()}
                    </div>
                  </div>
                </div>

                {customerWallet?.account_number ? (
                  <div
                    style={{
                      padding: "14px",
                      borderRadius: "14px",
                      backgroundColor: "#F4F9F5",
                      border: "1px solid #BBF7D0",
                      marginBottom: "18px",
                    }}
                  >
                    <div style={{ fontSize: "11px", fontWeight: 800, color: "#143c2d", marginBottom: "6px" }}>
                      Transfer to Top Up Instantly ({customerWallet.bank_name || "Dedicated Bank"})
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
                      <div>
                        <div style={{ fontSize: "18px", fontWeight: 900, fontFamily: "monospace", letterSpacing: "0.08em", color: "#111827" }}>
                          {customerWallet.account_number}
                        </div>
                        {customerWallet.account_name && (
                          <div style={{ fontSize: "11px", color: "#4B5563", marginTop: "2px" }}>
                            {customerWallet.account_name}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(customerWallet.account_number);
                          setCopiedNubanInModal(true);
                          setTimeout(() => setCopiedNubanInModal(false), 2000);
                        }}
                        style={{
                          padding: "8px 12px",
                          borderRadius: "10px",
                          border: "none",
                          backgroundColor: "#1B4332",
                          color: "#FFFFFF",
                          fontSize: "11px",
                          fontWeight: 700,
                          cursor: "pointer",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {copiedNubanInModal ? "Copied!" : "Copy NUBAN"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p style={{ margin: "0 0 18px", fontSize: "12px", color: "#4B5563", lineHeight: 1.5 }}>
                    Top up your Bems Wallet from your profile or switch to Card / Bank Transfer to complete this order now.
                  </p>
                )}

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <button
                    type="button"
                    onClick={() => {
                      setInsufficientWalletModalOpen(false);
                      setPayMethod("monnify");
                    }}
                    style={{
                      width: "100%",
                      padding: "12px",
                      borderRadius: "12px",
                      border: "none",
                      background: "linear-gradient(135deg, #143c2d 0%, #1e5a44 100%)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    Pay with Card / Bank Transfer Instead
                  </button>
                  <div style={{ display: "flex", gap: "10px" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setInsufficientWalletModalOpen(false);
                        navigate("/profile?tab=wallet");
                      }}
                      style={{
                        flex: 1,
                        padding: "11px",
                        borderRadius: "12px",
                        border: "1px solid #BBF7D0",
                        backgroundColor: "#F4F9F5",
                        color: "#143c2d",
                        fontSize: "12px",
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      Go to My Wallet
                    </button>
                    <button
                      type="button"
                      onClick={() => setInsufficientWalletModalOpen(false)}
                      style={{
                        flex: 1,
                        padding: "11px",
                        borderRadius: "12px",
                        border: "1px solid #D1D5DB",
                        backgroundColor: "#FFFFFF",
                        color: "#374151",
                        fontSize: "12px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Wallet Payment PIN Authorization Popup Modal */}
      <AnimatePresence>
        {walletPinModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !loading && setWalletPinModalOpen(false)}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 60,
              backgroundColor: "rgba(15, 45, 32, 0.55)",
              backdropFilter: "blur(4px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "16px",
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              onClick={(e) => e.stopPropagation()}
              style={{
                width: "100%",
                maxWidth: "420px",
                backgroundColor: "#FFFFFF",
                borderRadius: "24px",
                boxShadow: "0 24px 60px rgba(0, 0, 0, 0.25)",
                border: "1px solid #E5E7EB",
                overflow: "hidden",
              }}
            >
              {/* Modal Header */}
              <div
                style={{
                  background: "linear-gradient(135deg, #143c2d 0%, #1B4332 100%)",
                  padding: "20px 24px",
                  color: "#FFFFFF",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                }}
              >
                <div>
                  <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.08em", color: "#A7F3D0" }}>
                    Bems Wallet Checkout
                  </div>
                  <h3 style={{ margin: "2px 0 0", fontSize: "18px", fontWeight: 900 }}>
                    {customerWallet && !customerWallet.has_payment_pin
                      ? "Set 4-Digit Payment PIN"
                      : "Authorize Payment"}
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setWalletPinModalOpen(false)}
                  style={{
                    width: "32px",
                    height: "32px",
                    borderRadius: "10px",
                    border: "1px solid rgba(255,255,255,0.2)",
                    backgroundColor: "rgba(255,255,255,0.1)",
                    color: "#FFFFFF",
                    fontSize: "16px",
                    fontWeight: 700,
                    cursor: loading ? "not-allowed" : "pointer",
                  }}
                >
                  ✕
                </button>
              </div>

              {/* Modal Body */}
              <form onSubmit={handleConfirmWalletPinModal} style={{ padding: "22px 24px" }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "12px 14px",
                    borderRadius: "14px",
                    backgroundColor: "#F4F9F5",
                    border: "1px solid #D1FAE5",
                    marginBottom: "18px",
                  }}
                >
                  <div>
                    <div style={{ fontSize: "11px", fontWeight: 700, color: "#6B7280" }}>Order Total</div>
                    <div style={{ fontSize: "18px", fontWeight: 900, color: "#143c2d" }}>
                      ₦{total.toLocaleString()}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: "11px", fontWeight: 700, color: "#6B7280" }}>Wallet Balance</div>
                    <div style={{ fontSize: "14px", fontWeight: 800, color: "#1B4332" }}>
                      ₦{Number(customerWallet?.balance || 0).toLocaleString()}
                    </div>
                  </div>
                </div>

                {customerWallet && !customerWallet.has_payment_pin ? (
                  <p style={{ margin: "0 0 14px", fontSize: "12px", color: "#4B5563", lineHeight: 1.5 }}>
                    Create a 4-digit Payment PIN to protect your wallet balance and complete this order.
                  </p>
                ) : (
                  <p style={{ margin: "0 0 14px", fontSize: "12px", color: "#4B5563", lineHeight: 1.5 }}>
                    Enter your 4-digit Wallet Payment PIN to confirm this order.
                  </p>
                )}

                {walletPinModalError && (
                  <div
                    style={{
                      marginBottom: "14px",
                      padding: "10px 12px",
                      borderRadius: "12px",
                      backgroundColor: "#FEF2F2",
                      border: "1px solid #FECACA",
                      color: "#B91C1C",
                      fontSize: "12px",
                      fontWeight: 600,
                    }}
                  >
                    {walletPinModalError}
                  </div>
                )}

                <div style={{ marginBottom: customerWallet && !customerWallet.has_payment_pin ? "12px" : "8px" }}>
                  <label
                    htmlFor="modal-wallet-pin"
                    style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#143c2d", marginBottom: "6px" }}
                  >
                    {customerWallet && !customerWallet.has_payment_pin ? "New 4-Digit Payment PIN" : "4-Digit Payment PIN"}
                  </label>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <input
                      id="modal-wallet-pin"
                      type={showWalletPin ? "text" : "password"}
                      inputMode="numeric"
                      maxLength={4}
                      autoFocus
                      autoComplete="one-time-code"
                      value={walletPin}
                      onChange={(e) => setWalletPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="••••"
                      style={{
                        flex: 1,
                        padding: "12px 14px",
                        borderRadius: "12px",
                        border: "1.5px solid #A7F3D0",
                        backgroundColor: "#FFFFFF",
                        fontSize: "20px",
                        fontWeight: 800,
                        letterSpacing: "0.4em",
                        fontFamily: "monospace",
                        textAlign: "center",
                        color: "#111827",
                        outline: "none",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowWalletPin((s) => !s)}
                      style={{
                        padding: "0 14px",
                        borderRadius: "12px",
                        border: "1px solid #D1D5DB",
                        backgroundColor: "#F9FAFB",
                        fontSize: "12px",
                        fontWeight: 700,
                        color: "#374151",
                        cursor: "pointer",
                      }}
                    >
                      {showWalletPin ? "Hide" : "Show"}
                    </button>
                  </div>
                </div>

                {customerWallet && !customerWallet.has_payment_pin ? (
                  <div style={{ marginBottom: "14px" }}>
                    <label
                      htmlFor="modal-wallet-confirm-pin"
                      style={{ display: "block", fontSize: "11px", fontWeight: 800, color: "#143c2d", marginBottom: "6px" }}
                    >
                      Confirm 4-Digit Payment PIN
                    </label>
                    <input
                      id="modal-wallet-confirm-pin"
                      type={showWalletPin ? "text" : "password"}
                      inputMode="numeric"
                      maxLength={4}
                      value={walletConfirmPin}
                      onChange={(e) => setWalletConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                      placeholder="••••"
                      style={{
                        width: "100%",
                        padding: "12px 14px",
                        borderRadius: "12px",
                        border: "1.5px solid #A7F3D0",
                        backgroundColor: "#FFFFFF",
                        fontSize: "20px",
                        fontWeight: 800,
                        letterSpacing: "0.4em",
                        fontFamily: "monospace",
                        textAlign: "center",
                        color: "#111827",
                        outline: "none",
                        boxSizing: "border-box",
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: "16px" }}>
                    <button
                      type="button"
                      onClick={() => {
                        setWalletPinModalOpen(false);
                        navigate("/profile?tab=wallet");
                      }}
                      style={{
                        background: "none",
                        border: "none",
                        padding: 0,
                        fontSize: "11px",
                        fontWeight: 700,
                        color: "#1B4332",
                        textDecoration: "underline",
                        cursor: "pointer",
                      }}
                    >
                      Forgot / Reset PIN?
                    </button>
                  </div>
                )}

                <div style={{ display: "flex", gap: "10px" }}>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => setWalletPinModalOpen(false)}
                    style={{
                      flex: 1,
                      padding: "12px",
                      borderRadius: "12px",
                      border: "1px solid #D1D5DB",
                      backgroundColor: "#FFFFFF",
                      color: "#374151",
                      fontSize: "13px",
                      fontWeight: 700,
                      cursor: loading ? "not-allowed" : "pointer",
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    style={{
                      flex: 2,
                      padding: "12px",
                      borderRadius: "12px",
                      border: "none",
                      background: loading
                        ? "#9CA3AF"
                        : "linear-gradient(135deg, #143c2d 0%, #1e5a44 100%)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      fontWeight: 800,
                      cursor: loading ? "not-allowed" : "pointer",
                    }}
                  >
                    {loading
                      ? "Processing…"
                      : customerWallet && !customerWallet.has_payment_pin
                      ? `Save PIN & Pay ₦${total.toLocaleString()}`
                      : `Confirm & Pay ₦${total.toLocaleString()}`}
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </PageWrapper>
  );
}
