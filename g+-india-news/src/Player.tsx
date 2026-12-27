import React, { useEffect, useRef, useState } from "react";

// Plays a Bunny HLS stream (or a plain MP4). Safari plays HLS itself; other
// browsers load hls.js, and only when a video is actually opened.
export default function Player({ src, poster, active, dataSaver, onError }: { src: string; poster?: string; active: boolean; dataSaver: boolean; onError: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [wanted, setWanted] = useState(!dataSaver); // Data Saver: nothing downloads until tapped
  const load = active && wanted;

  useEffect(() => {
    const video = ref.current;
    if (!video || !load) return;
    let cancelled = false;
    let destroy = () => {};
    const isHls = /\.m3u8(\?|$)/i.test(src);
    if (!isHls || video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = src;
      void video.play().catch(() => {});
    } else {
      void import("hls.js/light").then(({ default: Hls }) => {
        if (cancelled) return;
        if (!Hls.isSupported()) return onError();
        const hls = new Hls({ capLevelToPlayerSize: true, maxBufferLength: dataSaver ? 6 : 20 });
        destroy = () => hls.destroy();
        if (dataSaver) hls.on(Hls.Events.MANIFEST_PARSED, () => { hls.autoLevelCapping = 0; });
        hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) onError(); });
        hls.loadSource(src);
        hls.attachMedia(video);
        void video.play().catch(() => {});
      }).catch(() => { if (!cancelled) onError(); });
    }
    return () => {
      cancelled = true;
      destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
    // onError is a fresh closure each render; it must not restart playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, src, dataSaver]);

  return (
    <>
      <video ref={ref} poster={poster} muted loop playsInline controls={load} preload="none" onError={() => load && ref.current?.getAttribute("src") && onError()}
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", background: "#000" }} />
      {!wanted && (
        <button onClick={() => setWanted(true)} style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%,-50%)", zIndex: 2, background: "#E01B22", color: "#fff", border: "none", borderRadius: 999, padding: "14px 22px", fontWeight: 700, cursor: "pointer" }}>
          ▶ Play (Data Saver is on)
        </button>
      )}
    </>
  );
}
