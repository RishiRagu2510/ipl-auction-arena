// Terms of use and privacy policy (drafts until a lawyer has reviewed them, README section 10).
import { Alert, Card } from '@arena/ui';
import { useQuery } from '@tanstack/react-query';
import { api } from '../client';
import { LegalText } from '../legal-text';
import { Loading } from '../shell';

export function LegalPage({ doc }: { doc: 'terms' | 'privacy' }) {
  const q = useQuery({
    queryKey: ['legal', doc],
    queryFn: () => api.legal(doc),
    staleTime: Infinity,
  });
  if (q.isPending) return <Loading />;
  if (!q.data) return <Alert tone="error">This page could not be loaded.</Alert>;
  return (
    <Card as="article" className="mx-auto max-w-3xl">
      {q.data.draft ? (
        <div className="mb-4">
          <Alert>
            Draft, version {q.data.version}: still to be reviewed by a lawyer before launch.
          </Alert>
        </div>
      ) : null}
      <LegalText text={q.data.text} />
    </Card>
  );
}
