import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import "react-quill-new/dist/quill.snow.css"; // styles for About Us rich text
import {
  FaMapMarkerAlt,
  FaWhatsapp,
  FaInstagram,
  FaFacebook,
  FaYoutube,
  FaGlobe,
  FaPhoneAlt,
  FaEnvelope,
  FaUser,
  FaTimes,
  FaChevronLeft,
  FaChevronRight,
} from "react-icons/fa";
import { FcGoogle } from "react-icons/fc";
import { MdQrCodeScanner } from "react-icons/md";
import axios from "axios";

// Change this when you deploy
const API_BASE = "https://api.initcart.com";

const INSTAGRAM_GRADIENT_ID = "qr-instagram-gradient";

// 7 original links (phone and email are shown only in the Contact Us tab)
// color   = brand colour of the icon itself (no circle, no ring)
// backing = white patch behind the cut-out part of the icon (YouTube play, Facebook "f")
const LINKS = [
  { key: "map_link", label: "Location", icon: FaMapMarkerAlt, color: "#ea4335" },
  { key: "whatsapp_link", label: "WhatsApp", icon: FaWhatsapp, color: "#25d366" },
  { key: "google_review_link", label: "Google Review", icon: FcGoogle },
  { key: "instagram_link", label: "Instagram", icon: FaInstagram, color: `url(#${INSTAGRAM_GRADIENT_ID})` },
  { key: "facebook_link", label: "Facebook", icon: FaFacebook, color: "#1877f2", backing: "inset-[1px] rounded-full" },
  { key: "youtube_link", label: "YouTube", icon: FaYoutube, color: "#ff0000", backing: "inset-x-4 inset-y-4" },
  { key: "website_link", label: "Website", icon: FaGlobe, color: "#38bdf8" },
];

const TABS = [
  { key: "about", label: "About Us" },
  { key: "gallery", label: "Gallery" },
  { key: "contact", label: "Contact Us" },
];

// Adds https:// when it is missing (otherwise "www.abc.com" opens as a page of
// your own site) and blocks unsafe links such as "javascript:".
const toExternalUrl = (value) => {
  const url = String(value || "").trim();
  if (!url) return "";
  if (/^(https?:|tel:|mailto:|whatsapp:|geo:)/i.test(url)) return url;
  if (/^[a-z][a-z0-9+-]*:/i.test(url)) return "";
  return `https://${url.replace(/^\/+/, "")}`;
};

// Avoids "+91+91..." when the saved number already has the country code
const toTelLink = (phone) => {
  const raw = String(phone).trim();
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+")) return `tel:+${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `tel:+${digits}`;
  return `tel:+91${digits.replace(/^0+/, "")}`;
};

const getDomain = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, "").toUpperCase();
  } catch {
    return url;
  }
};

// Quill 2 saves every list item inside <ol> (bullets too, marked with data-list)
// and draws the numbers with a helper <span class="ql-ui">, which does not work
// on a public page. Here we remove those helper spans and rebuild proper
// <ol> (1. 2. 3.) and <ul> (bullets) lists with correct numbering.
const normalizeHtml = (html) => {
  if (typeof window === "undefined") return html;
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html");
  const root = doc.getElementById("root");
  if (!root) return html;

  root.querySelectorAll(".ql-ui").forEach((n) => n.remove());

  root.querySelectorAll("ol, ul").forEach((list) => {
    const items = Array.from(list.children).filter((c) => c.tagName === "LI");
    if (!items.some((li) => li.hasAttribute("data-list"))) return;

    const frag = doc.createDocumentFragment();
    const counters = []; // one number counter per indent level
    let current = null;
    let currentType = null;

    items.forEach((li) => {
      const type = li.getAttribute("data-list") === "bullet" ? "ul" : "ol";
      const level = Number(li.className.match(/ql-indent-(\d)/)?.[1] || 0);
      li.removeAttribute("data-list");

      if (type === "ol") {
        counters.length = level + 1;
        counters[level] = (counters[level] || 0) + 1;
        li.setAttribute("value", String(counters[level]));
      } else {
        counters.length = level;
      }

      if (type !== currentType) {
        current = doc.createElement(type);
        frag.appendChild(current);
        currentType = type;
      }
      current.appendChild(li);
    });

    list.replaceWith(frag);
  });

  // Links inside About Us open in a new tab
  root.querySelectorAll("a[href]").forEach((a) => {
    const href = toExternalUrl(a.getAttribute("href"));
    if (href) a.setAttribute("href", href);
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener noreferrer");
  });

  return root.innerHTML;
};

// Quill often stores spaces as &nbsp;, which stops lines from wrapping
// between words. Use normal spaces instead.
const cleanAboutHtml = (html) => {
  const safe = DOMPurify.sanitize((html || "").replace(/&nbsp;|\u00a0/g, " "), {
    ADD_ATTR: ["target"],
  });
  return normalizeHtml(safe);
};

const hasVisibleContent = (html) =>
  /<(img|video|iframe)\b/i.test(html) || html.replace(/<[^>]*>/g, "").trim() !== "";

const ABOUT_STYLES = `
  .about-content .ql-editor ol { list-style: decimal outside; padding-left: 1.5em; margin: 0.5em 0; }
  .about-content .ql-editor ul { list-style: disc outside; padding-left: 1.5em; margin: 0.5em 0; }
  .about-content .ql-editor li { list-style: inherit; padding-left: 0.25em; }
  .about-content .ql-editor li::before { content: none; display: none; }
  .about-content .ql-editor ol li.ql-indent-1 { list-style-type: lower-alpha; }
  .about-content .ql-editor ol li.ql-indent-2 { list-style-type: lower-roman; }
  ${[1, 2, 3, 4, 5, 6, 7, 8]
    .map((n) => `.about-content .ql-editor li.ql-indent-${n} { margin-left: ${n * 1.5}em; }`)
    .join("\n")}
  .about-content .ql-editor img { max-width: 100%; height: auto; }
  .qr-slider { scrollbar-width: none; }
  .qr-slider::-webkit-scrollbar { display: none; }
`;

// Full screen popup: swipe (mobile), arrow buttons, keyboard arrows and Esc
const Lightbox = ({ images, startIndex, onClose }) => {
  const sliderRef = useRef(null);
  const indexRef = useRef(startIndex);
  const [index, setIndex] = useState(startIndex);
  const total = images.length;

  const goTo = useCallback(
    (next, behavior = "smooth") => {
      const el = sliderRef.current;
      if (!el) return;
      const safe = Math.max(0, Math.min(next, total - 1));
      el.scrollTo({ left: safe * el.clientWidth, behavior });
    },
    [total]
  );

  // Open directly on the clicked image (before the popup is painted)
  useLayoutEffect(() => {
    goTo(startIndex, "auto");
  }, [startIndex, goTo]);

  // Stop the page behind from scrolling
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") goTo(indexRef.current - 1);
      if (e.key === "ArrowRight") goTo(indexRef.current + 1);
    };
    // Keep the same image in view when the phone is rotated
    const onResize = () => goTo(indexRef.current, "auto");

    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [goTo, onClose]);

  const handleScroll = (e) => {
    const { scrollLeft, clientWidth } = e.currentTarget;
    if (!clientWidth) return;
    const next = Math.round(scrollLeft / clientWidth);
    indexRef.current = next;
    setIndex(next);
  };

  const arrowClass =
    "absolute top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full bg-black/50 text-white flex items-center justify-center cursor-pointer";

  return (
    <div className="fixed inset-0 z-50 bg-black/95" role="dialog" aria-modal="true" aria-label="Image viewer">
      <div className="absolute top-0 inset-x-0 z-10 flex items-center justify-between p-4">
        <span className="text-white text-sm font-semibold">
          {index + 1} / {total}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center cursor-pointer"
        >
          <FaTimes size={18} />
        </button>
      </div>

      <div
        ref={sliderRef}
        onScroll={handleScroll}
        className="qr-slider flex w-full h-full overflow-x-auto overflow-y-hidden snap-x snap-mandatory overscroll-contain"
      >
        {images.map((g, i) => (
          <div
            key={g.id}
            onClick={(e) => e.target === e.currentTarget && onClose()}
            className="w-full h-full flex-shrink-0 snap-center snap-always flex items-center justify-center px-2 py-16"
          >
            <img
              src={g.image}
              alt={`gallery ${i + 1}`}
              draggable={false}
              className="max-w-full max-h-full object-contain select-none"
            />
          </div>
        ))}
      </div>

      {index > 0 && (
        <button type="button" onClick={() => goTo(index - 1)} aria-label="Previous image" className={`${arrowClass} left-3`}>
          <FaChevronLeft />
        </button>
      )}
      {index < total - 1 && (
        <button type="button" onClick={() => goTo(index + 1)} aria-label="Next image" className={`${arrowClass} right-3`}>
          <FaChevronRight />
        </button>
      )}
    </div>
  );
};

const QRPublicPage = () => {
  const { slug } = useParams();
  const [card, setCard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null); // null | "notfound" | "failed"
  const [activeTab, setActiveTab] = useState("about");
  const [lightboxIndex, setLightboxIndex] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    const fetchCard = async () => {
      setLoading(true);
      setError(null);
      setCard(null);
      setActiveTab("about");
      setLightboxIndex(null);
      try {
        const res = await axios.get(
          `${API_BASE}/api/ecommerce/public/qrcards/${encodeURIComponent(slug)}/`,
          { signal: controller.signal }
        );
        setCard(res.data);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err.response?.status === 404 ? "notfound" : "failed");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    if (slug) fetchCard();
    return () => controller.abort();
  }, [slug, reloadKey]);

  const aboutHtml = useMemo(() => cleanAboutHtml(card?.about_us), [card?.about_us]);
  const closeLightbox = useCallback(() => setLightboxIndex(null), []);

  if (loading) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-blue-600">
        <MdQrCodeScanner className="text-white text-5xl animate-pulse" />
        <p className="mt-4 text-white font-medium">Loading your card...</p>
      </div>
    );
  }

  if (error || !card) {
    const failed = error === "failed";
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-blue-600 px-4">
        <div className="bg-white rounded-3xl p-10 shadow-2xl text-center max-w-sm">
          <div className="w-24 h-24 bg-blue-600 rounded-full flex items-center justify-center mx-auto mb-6">
            <MdQrCodeScanner className="text-white text-4xl" />
          </div>
          <h2 className="text-2xl font-bold text-gray-800 mb-3">
            {failed ? "Something Went Wrong" : "Card Not Found"}
          </h2>
          <p className="text-gray-600">
            {failed
              ? "We could not load this card. Please check your internet and try again."
              : "The QR card you're looking for doesn't exist or has been removed."}
          </p>
          {failed && (
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="mt-6 bg-blue-600 text-white font-bold rounded-full px-8 py-2 cursor-pointer"
            >
              Try Again
            </button>
          )}
        </div>
      </div>
    );
  }

  const gallery = (card.gallery || []).filter((g) => g.image);
  const hasContact = card.contact_name || card.phone || card.email;
  const hasAbout = hasVisibleContent(aboutHtml);
  const bottomUrl = toExternalUrl(card.bottom_link);
  const buttonClass =
    "block bg-[#f8dd1b] text-[#0b3a75] text-center font-black text-2xl rounded-3xl py-4 px-4 shadow-lg break-words";

  return (
    <div className="min-h-screen w-full bg-[#0b3a75] flex flex-col items-center pb-10">
      <style>{ABOUT_STYLES}</style>

      {/* Gradient used by the Instagram icon */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <linearGradient id={INSTAGRAM_GRADIENT_ID} x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#feda75" />
            <stop offset="35%" stopColor="#fa7e1e" />
            <stop offset="65%" stopColor="#d62976" />
            <stop offset="100%" stopColor="#962fbf" />
          </linearGradient>
        </defs>
      </svg>

      <div className="w-full max-w-md">
        {/* Cover: 16:9 box. A 1280 x 720 image fills it exactly (no stretch, no crop) */}
        <div className="relative">
          <div className="relative w-full aspect-video overflow-hidden bg-white/10">
            {card.cover_image && (
              <img
                src={card.cover_image}
                alt="cover"
                className="absolute inset-0 block w-full h-full object-contain"
              />
            )}
          </div>

          {/* Round logo overlapping the bottom of the cover */}
          <div className="absolute left-1/2 -translate-x-1/2 -bottom-12 w-24 h-24 rounded-full border-4 border-white bg-white overflow-hidden flex items-center justify-center shadow-lg">
            {card.logo ? (
              <img src={card.logo} alt={card.name} className="w-full h-full object-cover" />
            ) : (
              <FaUser className="text-[#0b3a75] text-3xl" />
            )}
          </div>
        </div>

        {/* Name below the cover image */}
        <h1 className="mt-16 px-4 text-center text-2xl font-extrabold text-white break-words">
          {card.name}
        </h1>

        {/* Link icons in their own shape, with name below */}
        <div className="flex flex-wrap justify-center gap-x-3 gap-y-4 px-4 mt-6">
          {LINKS.map(({ key, label, icon: Icon, color, backing }) => {
            const url = toExternalUrl(card[key]);
            if (!url) return null;
            return (
              <a
                key={key}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-[72px] flex flex-col items-center gap-1.5 transition-transform active:scale-90"
              >
                <span className="relative w-12 h-12 flex items-center justify-center">
                  {backing && <span className={`absolute bg-white ${backing}`} />}
                  <Icon size={48} className="relative" style={color ? { fill: color } : undefined} />
                </span>
                <span className="text-white text-xs font-medium text-center leading-tight">{label}</span>
              </a>
            );
          })}
        </div>

        {/* Tabs */}
        <div className="px-4 mt-8">
          <div className="grid grid-cols-3 gap-2 mb-4">
            {TABS.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`py-2 rounded-full text-sm font-bold cursor-pointer transition-colors ${
                  activeTab === tab.key ? "bg-[#f8dd1b] text-[#0b3a75]" : "bg-white/10 text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Selected tab content */}
          <div className="bg-white rounded-2xl p-5 min-h-[10rem] text-gray-800">
            {activeTab === "about" &&
              (hasAbout ? (
                <div className="ql-snow about-content">
                  <div
                    className="ql-editor"
                    style={{
                      padding: 0,
                      height: "auto",
                      overflow: "visible",
                      wordBreak: "normal",
                      overflowWrap: "break-word",
                    }}
                    dangerouslySetInnerHTML={{ __html: aboutHtml }}
                  />
                </div>
              ) : (
                <p className="text-gray-400 text-center text-sm">No information added yet.</p>
              ))}

            {activeTab === "gallery" &&
              (gallery.length > 0 ? (
                <div className="grid grid-cols-2 gap-2">
                  {gallery.map((g, i) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setLightboxIndex(i)}
                      aria-label={`Open image ${i + 1}`}
                      className="block w-full aspect-square overflow-hidden rounded-xl bg-gray-100 cursor-pointer"
                    >
                      <img
                        src={g.image}
                        alt={`gallery ${i + 1}`}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-gray-400 text-center text-sm">No images added yet.</p>
              ))}

            {activeTab === "contact" &&
              (hasContact ? (
                <div className="space-y-4">
                  {card.contact_name && (
                    <div className="flex items-center gap-3">
                      <span className="w-9 h-9 flex-shrink-0 rounded-full bg-[#0b3a75]/10 flex items-center justify-center">
                        <FaUser className="text-[#0b3a75] text-sm" />
                      </span>
                      <span className="font-medium break-words min-w-0">{card.contact_name}</span>
                    </div>
                  )}
                  {card.phone && (
                    <a href={toTelLink(card.phone)} className="flex items-center gap-3">
                      <span className="w-9 h-9 flex-shrink-0 rounded-full bg-[#0b3a75]/10 flex items-center justify-center">
                        <FaPhoneAlt className="text-[#0b3a75] text-sm" />
                      </span>
                      <span className="font-medium">{card.phone}</span>
                    </a>
                  )}
                  {card.email && (
                    <a href={`mailto:${card.email}`} className="flex items-center gap-3">
                      <span className="w-9 h-9 flex-shrink-0 rounded-full bg-[#0b3a75]/10 flex items-center justify-center">
                        <FaEnvelope className="text-[#0b3a75] text-sm" />
                      </span>
                      <span className="font-medium break-all min-w-0">{card.email}</span>
                    </a>
                  )}
                </div>
              ) : (
                <p className="text-gray-400 text-center text-sm">No contact details added yet.</p>
              ))}
          </div>
        </div>

        {/* Link (shown as text) + button text — at the very end */}
        <div className="px-4 mt-8">
          {bottomUrl && (
            <a
              href={bottomUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block text-center text-white font-semibold tracking-wide text-sm break-all mb-4"
            >
              {getDomain(bottomUrl)}
            </a>
          )}

          {card.button_text &&
            (bottomUrl ? (
              <a href={bottomUrl} target="_blank" rel="noopener noreferrer" className={buttonClass}>
                {card.button_text}
              </a>
            ) : (
              <div className={buttonClass}>{card.button_text}</div>
            ))}
        </div>
      </div>

      {lightboxIndex !== null && gallery.length > 0 && (
        <Lightbox images={gallery} startIndex={lightboxIndex} onClose={closeLightbox} />
      )}
    </div>
  );
};

export default QRPublicPage;