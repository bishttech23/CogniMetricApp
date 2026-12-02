import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'wouter';

const LEGAL_NAV = [
  { slug: 'privacy', label: 'Privacy Policy' },
  { slug: 'terms', label: 'Terms & Conditions' },
  { slug: 'subscription', label: 'Subscription Terms' },
  { slug: 'cancellation', label: 'Cancellation Policy' },
  { slug: 'refund', label: 'Refund Policy' },
  { slug: 'cookies', label: 'Cookie Policy' },
  { slug: 'disclaimer', label: 'Assessment Disclaimer' },
];

export function LegalPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug || 'privacy';
  const [doc, setDoc] = useState<{ title: string; content: string; updatedAt: string } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/legal/${encodeURIComponent(slug)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setDoc(d))
      .finally(() => setLoading(false));
  }, [slug]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
        <aside className="lg:col-span-3">
          <h2 className="font-display font-bold text-sm text-slate-900 mb-3">
            Legal & Compliance
          </h2>
          <nav className="space-y-1">
            {LEGAL_NAV.map((item) => (
              <Link
                key={item.slug}
                href={`/legal/${item.slug}`}
                className={`block px-3 py-2 text-sm rounded-lg transition-colors ${
                  slug === item.slug
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </aside>

        <article className="lg:col-span-9 bg-white border border-slate-200 rounded-2xl p-6 sm:p-10">
          {loading ? (
            <div className="h-40 bg-slate-100 rounded-xl animate-pulse" />
          ) : doc ? (
            <>
              <p className="text-xs text-slate-500">
                CogniMetric Assessment Services Ltd. · Last updated{' '}
                {new Date(doc.updatedAt).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
              <h1 className="mt-2 font-display font-bold text-3xl text-slate-900 tracking-tight">
                {doc.title}
              </h1>
              <div className="mt-6 prose prose-slate max-w-none text-base text-slate-700 leading-relaxed whitespace-pre-line">
                {doc.content}
              </div>
            </>
          ) : (
            <p className="text-sm text-slate-600">Requested policy document was not found.</p>
          )}
        </article>
      </div>
    </div>
  );
}
