"use client";

import { useEffect, useState } from "react";

type InstallPrompt = Event & {
  prompt: () => void;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/**
 * "Install App" CTA. Chrome/Edge fire `beforeinstallprompt` when the site is
 * installable; we hold onto that event and replay it on click. iOS Safari has
 * no such event, so it gets the Share → Add to Home Screen hint instead.
 */
export function InstallApp() {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [installed, setInstalled] = useState(false);
  const [hint, setHint] = useState("");

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPrompt(e as InstallPrompt);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPrompt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    if (window.matchMedia("(display-mode: standalone)").matches) setInstalled(true);

    navigator.serviceWorker?.register("/sw.js").catch(() => {
      /* registration is best-effort */
    });

    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(""), 4000);
    return () => clearTimeout(timer);
  }, [hint]);

  if (installed) return null;

  const handleClick = async () => {
    if (!prompt) {
      setHint("Open your browser menu and choose “Add to Home Screen”.");
      return;
    }
    prompt.prompt();
    const { outcome } = await prompt.userChoice;
    setPrompt(null);
    if (outcome === "dismissed") setHint("You can install it any time from the browser menu.");
  };

  return (
    <div style={{ position: "relative" }}>
      <button className="cta" onClick={() => void handleClick()}>
        Install App
      </button>
      {hint && (
        <span
          role="status"
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            whiteSpace: "nowrap",
            fontSize: 12,
            background: "var(--ink, #111418)",
            color: "#fff",
            padding: "6px 10px",
            borderRadius: 8,
            zIndex: 20,
          }}
        >
          {hint}
        </span>
      )}
    </div>
  );
}
