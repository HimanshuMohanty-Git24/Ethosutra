import { Link } from 'react-router';
import { usePageMeta } from '../components/Layout';
import { DESTINATIONS } from '../lib/site';

export default function NotFound() {
  usePageMeta('Not in the archive', 'This page is not part of the Ethosutra archive.');
  return (
    <div className="page">
      <header className="page-hero wrap">
        <p className="eyebrow">Error 404 · unrecorded</p>
        <h1>
          This page was never <em>recorded.</em>
        </h1>
        <p className="lead">
          The archive keeps everything that happened in Season One, and nothing that did not. Choose a room of the museum
          instead.
        </p>
      </header>
      <div className="wrap section tight">
        <ul className="nf-list">
          {DESTINATIONS.map((d) => (
            <li key={d.path}>
              <Link to={d.path}>
                <span className="mono faint">{d.num}</span> {d.title}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
