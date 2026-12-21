import './Seal.css'

/** The done tick: a ring, then its check, drawing themselves once. The page sets its size and colour. */
export function Seal({ className }: { className?: string }) {
  return <svg className={className ? `seal ${className}` : 'seal'} viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29"/><path d="M20 33l8 8 16-17"/></svg>
}
