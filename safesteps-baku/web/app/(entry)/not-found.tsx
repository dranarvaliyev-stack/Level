export default function NotFound() {
  const base = process.env.BASE_PATH ?? "";
  return <main style={{ font: "16px/1.6 Inter, system-ui, sans-serif", maxWidth: 460, margin: "18vh auto 0", padding: 24 }}><h1 style={{ fontSize: 26, lineHeight: 1.2, margin: "0 0 10px" }}>This page does not exist</h1><p>The address may have changed. <a href={`${base}/en/`}>Open SafeSteps Baku</a></p><p lang="az">Bu səhifə yoxdur. <a href={`${base}/az/`}>SafeSteps Baku-nu aç</a></p></main>;
}
