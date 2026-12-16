import { useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Capacitor } from "@capacitor/core";

// Module-level flag: sirf app ke cold start par ek baar chalega
let handled = false;

const isLoggedIn = () =>
  !!(sessionStorage.getItem("customer_token") || localStorage.getItem("customer_token"));

export default function StartupAuthRedirect() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (handled) return;
    handled = true;

    if (!Capacitor.isNativePlatform()) return; // website par kuch nahi karega

    if (!isLoggedIn() && location.pathname !== "/customer/login") {
      // Deep link se aaye ho to login ke baad wahi page khulega
      if (location.pathname !== "/") {
        sessionStorage.setItem("redirectAfterLogin", location.pathname + location.search);
      }
      navigate("/customer/login", { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}