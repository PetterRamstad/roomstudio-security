import { PageHeader } from './parts';

export function NotFound() {
  return (
    <div className="page">
      <PageHeader title="Page not found" lead="There is no page at this address." />
      <p>
        <a href="#/">Go to the overview</a>
      </p>
    </div>
  );
}
