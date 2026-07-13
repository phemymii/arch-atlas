import { lazy } from 'react';

const Heavy = lazy(() => import('../components/Heavy'));

export default function Home() {
  return <Heavy />;
}
