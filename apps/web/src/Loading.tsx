export default function Loading({ text = 'Memuat…' }: { text?: string }) {
  return <div className="loading" role="status" aria-live="polite"><span className="spinner" aria-hidden />{text}</div>;
}
