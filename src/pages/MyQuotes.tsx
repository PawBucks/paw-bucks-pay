import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { QuoteInbox } from '@/components/quotes/QuoteInbox';
import { BottomNav } from '@/components/BottomNav';
import { Button } from '@/components/ui/button';
export default function MyQuotes() {
  return <><main className="mx-auto max-w-4xl px-4 py-6 pb-32"><Button asChild variant="ghost" className="mb-4"><Link to="/discover"><ArrowLeft className="mr-2 h-4 w-4" />Back to search</Link></Button><QuoteInbox /></main><BottomNav /></>;
}
