import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const MESSAGES = [
  { text: "🎅🎄 Christmas holidays = lots of free slots! Come train or play with us 🎾", to: "/book", hash: "calendar" },
  { text: "🏆👥 Tennis Event on January 30, 2027 in Berlin, join our community and save your spot! 🤝", to: "/tennis-events", hash: undefined },
] as const;
const KEY = "youpi-promo-closed";

/** Small fixed promo bubble (bottom-right), alternating messages every 6s; closed for the session. */
export function PromoBubble() {
  const [visible, setVisible] = useState(false);
  const [index, setIndex] = useState(0);
  const [scrollHidden, setScrollHidden] = useState(false);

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
  useEffect(() => {
    let previous = window.scrollY;
    const onScroll = () => {
      const current = window.scrollY;
      if (Math.abs(current - previous) < 8) return;
      setScrollHidden(current > previous && current > 40);
      previous = current;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!visible) return null;
  const msg = MESSAGES[index];
  if (!msg) return null;
  return (
    <div className={`promo-position pointer-events-none fixed z-40 ${scrollHidden ? "promo-scroll-hidden" : ""}`}>
      <div className="promo-bounce promo-glow pointer-events-auto relative rounded-2xl border-4 border-clay bg-card p-5 pr-12 sm:p-6 sm:pr-14">
        <Link to={msg.to} hash={msg.hash} className="block text-lg font-bold leading-snug text-ink hover:text-clay sm:text-xl">
          {msg.text}
        </Link>
        <Button variant="ghost" size="icon"
          type="button"
          aria-label="Close"
          onClick={() => { sessionStorage.setItem(KEY, "1"); setVisible(false); }}
          className="absolute right-1.5 top-1.5 rounded-full text-ink hover:bg-muted"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
