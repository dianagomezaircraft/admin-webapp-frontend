import Link from 'next/link';
import { ArrowLeft, FileX } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';

export default function ClaimNotFound() {
  return (
    <div className="max-w-4xl mx-auto space-y-4">
      <Link href="/dashboard/claims" className="inline-flex items-center text-sm text-gray-600 hover:text-gray-900">
        <ArrowLeft className="w-4 h-4 mr-1" /> Back to Claims
      </Link>
      <Card>
        <CardContent className="p-10 text-center">
          <FileX className="w-10 h-10 text-gray-400 mx-auto mb-3" />
          <h2 className="text-xl font-semibold text-gray-900">Claim not found</h2>
          <p className="text-gray-600 mt-1">The claim doesn&apos;t exist or you don&apos;t have access to it.</p>
        </CardContent>
      </Card>
    </div>
  );
}
