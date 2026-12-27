export function LogoImg({ height = 44 }: { height?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/logo.svg" alt="G Plus India News" style={{ height, width: "auto", display: "block" }} />
  );
}
