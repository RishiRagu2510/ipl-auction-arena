import { Link } from 'react-router';
import { Title } from '../shell';

export function NotFound() {
  return (
    <div className="pt-10 text-center">
      <Title sub="There is nothing at this address.">Not found</Title>
      <Link to="/" className="text-gold-400 underline">
        Go to the start
      </Link>
    </div>
  );
}
