'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Plus, Pencil, Trash2, Loader2 } from 'lucide-react';
import { airlinesService, type Airline } from '@/lib/airlines';

export default function AirlinesPage() {
  const [airlines, setAirlines] = useState<Airline[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    loadAirlines();
  }, []);

  const loadAirlines = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await airlinesService.getAll();
      setAirlines(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load airlines');
      console.error('Error loading airlines:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to delete this airline?')) {
      return;
    }

    try {
      setDeletingId(id);
      await airlinesService.delete(id);
      setAirlines(airlines.filter(airline => airline.id !== id));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Failed to delete airline');
      console.error('Error deleting airline:', err);
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin text-blue-600 mx-auto mb-4" />
          <p className="text-gray-600">Loading airlines...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">Airlines</h2>
            <p className="text-gray-600 mt-1">Manage airline tenants</p>
          </div>
        </div>
        <Card className="border-red-200 bg-red-50">
          <CardContent className="p-6">
            <p className="text-red-800 mb-4">{error}</p>
            <Button onClick={loadAirlines} variant="secondary">
              Try Again
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold tracking-tight text-gray-900">Airlines</h2>
          <p className="mt-1 text-sm text-gray-600">Manage airline tenants</p>
        </div>
        <Link href="/dashboard/airlines/new" className="shrink-0 self-start sm:self-auto">
          <Button>
            <Plus className="h-4 w-4" />
            Add Airline
          </Button>
        </Link>
      </div>

      {/* Empty State */}
      {airlines.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <p className="text-gray-600 mb-4">No airlines found</p>
            <Link href="/dashboard/airlines/new" className="inline-flex">
              <Button>
                <Plus className="h-4 w-4" />
                Add Your First Airline
              </Button>
            </Link>
          </CardContent>
        </Card>
      ) : (
        /* Airlines Grid */
        <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {airlines.map((airline) => (
            <Card key={airline.id} className="flex h-full flex-col transition-shadow hover:shadow-md">
              <CardContent className="flex h-full flex-col gap-4 !p-5">
                <div className="flex items-start gap-3">
                  <div
                    className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg"
                    style={{ backgroundColor: `${airline.branding.primaryColor}20` }}
                  >
                    {airline.logo ? (
                      <img
                        src={airline.logo}
                        alt=""
                        className="h-8 w-8 object-contain"
                      />
                    ) : (
                      <span
                        className="px-1 text-center text-[11px] font-bold leading-none tracking-wide"
                        style={{ color: airline.branding.primaryColor }}
                      >
                        {airline.code}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <h3 className="line-clamp-2 text-base font-semibold leading-5 text-gray-900" title={airline.name}>
                      {airline.name}
                    </h3>
                    <p className="mt-0.5 truncate text-sm leading-5 text-gray-500">{airline.code}</p>
                  </div>
                  <span className="shrink-0">
                    <Badge variant={airline.active ? 'green' : 'gray'}>
                      {airline.active ? 'Active' : 'Inactive'}
                    </Badge>
                  </span>
                </div>

                <dl className="space-y-2 text-sm">
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-gray-600">Users</dt>
                    <dd className="font-medium tabular-nums text-gray-900">{airline._count.users}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-3">
                    <dt className="text-gray-600">Manuals</dt>
                    <dd className="font-medium tabular-nums text-gray-900">{airline._count.manualChapters}</dd>
                  </div>
                </dl>

                <div className="mt-auto flex items-center gap-2">
                  <Link href={`/dashboard/airlines/${airline.id}`} className="min-w-0 flex-1">
                    <Button variant="secondary" size="sm" className="w-full">
                      <Pencil className="h-4 w-4" />
                      Edit
                    </Button>
                  </Link>
                  <Button
                    variant="danger"
                    size="sm"
                    className="shrink-0"
                    aria-label={`Delete ${airline.name}`}
                    onClick={() => handleDelete(airline.id)}
                    disabled={deletingId === airline.id}
                  >
                    {deletingId === airline.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}