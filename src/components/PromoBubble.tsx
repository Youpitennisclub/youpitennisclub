import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";

const MESSAGES = [
  { text: "🎅🎄 Christmas holidays = lots of free slots! Come train or play with us 🎾", to: "/book", hash: "calendar" },
  { text: "🏆👥 Tennis Event on January 30, 2027 in Berlin, join our community and save your spot! 🤝", to: "/tennis-events", hash: undefined },
] as const;
const KEY = "youpi-promo-closed";

/** Small fixed promo bubble (bottom-right), alternating messages every 6s; closed for the session. */
export function PromoBubble() {
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (sessionStorage.getItem(KEY)) return;
    // Wait for the cookie banner choice so the two never overlap.
    const t = setInterval(() => {
      if (localStorage.getItem("youpi_cookie_consent")) { setVisible(true); clearInterval(t); }
    }, 3000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!visible) return;
    const i = setInterval(() => setIndex((n) => (n + 1) % MESSAGES.length), 6000);
    return () => clearInterval(i);
  }, [visible]);

  if (!visible) return null;
  const msg = MESSAGES[index]!;
  return (
    <div className="promo-bounce pointer-events-none fixed bottom-20 right-3 z-40 w-[min(13rem,calc(100vw-1.5rem))] sm:bottom-6 sm:right-6 sm:w-72">
      <div className="pointer-events-auto relative rounded-2xl border-2 border-clay bg-background p-3 pr-8 shadow-lg sm:p-4 sm:pr-9">
        <Link to={msg.to} hash={msg.hash} className="block text-xs font-semibold leading-snug text-ink hover:text-clay sm:text-sm">
          {msg.text}
        </Link>
        <button
          type="button"
          aria-label="Close"
          onClick={() => { sessionStorage.setItem(KEY, "1"); setVisible(false); }}
          className="absolute right-1.5 top-1.5 rounded-full p-1 text-ink/60 hover:bg-muted hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
