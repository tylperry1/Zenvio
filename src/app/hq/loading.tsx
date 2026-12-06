export default function HqLoading() {
  return (
    <div className="hq-page" aria-busy="true" aria-label="Loading headquarters">
      <div className="hq-heading">
        <div className="hq-heading-copy">
          <p className="hq-eyebrow">Zenvio HQ</p>
          <h1>Opening headquarters…</h1>
        </div>
      </div>
      <div className="hq-command">
        <div className="hq-command-copy">
          <span className="hq-command-eyebrow">Executive command center</span>
          <h2>Reading the operating record</h2>
        </div>
      </div>
      <div className="hq-kpis">
        {Array.from({ length: 4 }).map((_, index) => (
          <article className="hq-kpi" key={index}>
            <div className="hq-kpi-top">
              <span>Loading</span>
            </div>
            <strong>—</strong>
            <p>Fetching recorded data</p>
          </article>
        ))}
      </div>
      <div className="hq-skeleton">
        <span className="hq-skeleton-title" />
        <span className="hq-skeleton-line" />
        <span className="hq-skeleton-line" />
        <span className="hq-skeleton-line" />
      </div>
    </div>
  );
}
