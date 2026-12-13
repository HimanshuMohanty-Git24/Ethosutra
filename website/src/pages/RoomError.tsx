import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { usePageMeta } from '../components/Layout';

/** Shown inside the museum's frame when a room fails to render, instead of the router's bare default screen. The most
 * common cause on a static host is a page that was open across a new deployment: its old code chunks no longer exist,
 * and reloading fetches the current ones. */
export default function RoomError() {
  const err = useRouteError();
  usePageMeta('This room could not be opened', 'An error stopped this room of the Ethosutra archive from opening.');
  const message = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const stale = /dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(message);
  return (
    <div className="page">
      <header className="page-hero wrap">
        <p className="eyebrow">Error · not recorded</p>
        <h1>
          This room could not be <em>opened.</em>
        </h1>
        <p className="lead">
          {stale
            ? 'The archive was updated while this page was open. Reload to fetch the current version.'
            : 'Something stopped this room from drawing. The record itself is unchanged; reloading usually helps.'}
        </p>
      </header>
      <div className="wrap section tight">
        <div className="error-box" role="alert">
          <p className="small muted">{message}</p>
        </div>
        <p className="row" style={{ marginTop: '1.4rem' }}>
          <button type="button" className="btn" onClick={() => window.location.reload()}>
            Reload this page
          </button>
          <Link className="btn ghost" to="/">
            Return to the entrance
          </Link>
        </p>
      </div>
    </div>
  );
}
