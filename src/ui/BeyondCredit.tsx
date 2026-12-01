export function BeyondCredit({ size = 'compact' }: { size?: 'compact' | 'large' }) {
  const large = size === 'large'

  return (
    <div className={`beyond-credit${large ? ' is-large' : ''}`}>
      <img src="/images/beyond-mark.png" alt="" />
      <span className="beyond-credit-copy">
        <small>Software by</small>
        <strong>BEYOND Software Creation</strong>
      </span>
    </div>
  )
}
