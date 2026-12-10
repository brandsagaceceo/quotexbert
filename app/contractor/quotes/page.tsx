'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useAuth } from '@/lib/hooks/useAuth';
import { useRouter } from 'next/navigation';
import { formatBudgetDisplay } from '@/lib/currency';
import { reconcileQuoteItems } from '@/lib/contractor-quote-items';
import LiveQuoteBuilder from '@/components/LiveQuoteBuilder';
import QuoteFollowUp from '@/components/contractor/QuoteFollowUp';

interface Quote {
  id: string;
  title: string;
  description: string;
  scope: string;
  laborCost: number;
  materialCost: number;
  totalCost: number;
  status: string;
  isEdited: boolean;
  aiAnalysis: string | null;
  extractedRequirements: string | null;
  confidenceScore: number;
  sentAt: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  job: {
    id: string;
    isSeeded: boolean;
    title: string;
    description: string;
    budget: number;
    category: string;
  };
  conversation: {
    id: string;
    homeownerId: string;
  };
  items: QuoteItem[];
}

interface QuoteItem {
  id: string;
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  category: string;
  notes?: string;
}

export default function QuoteManagementPage() {
  const { authUser, isSignedIn, authLoading } = useAuth();
  const router = useRouter();
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [selectedQuote, setSelectedQuote] = useState<Quote | null>(null);
  const [followUpDirty, setFollowUpDirty] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [actionError, setActionError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [revisionQuote, setRevisionQuote] = useState<Quote | null>(null);
  const detailsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!isSignedIn) {
      router.push('/sign-in');
      return;
    }
    if (authUser?.role !== 'contractor') {
      router.push('/');
      return;
    }
    fetchQuotes();
  }, [authUser, isSignedIn, authLoading, router]);

  const fetchQuotes = async () => {
    setLoadError('');
    try {
      const response = await fetch(`/api/quotes?contractorId=${authUser?.id}`);
      if (response.ok) {
        const data = await response.json();
        if (!Array.isArray(data.quotes)) throw new Error('Invalid quotes response.');
        const loadedQuotes: Quote[] = data.quotes;
        setQuotes(loadedQuotes);
        const url = new URL(window.location.href);
        const linkedQuoteId = url.searchParams.get('quoteId');
        if (linkedQuoteId) {
          url.searchParams.delete('quoteId');
          window.history.replaceState(window.history.state, '', url);
          const linkedQuote = loadedQuotes.find((quote) => quote.id === linkedQuoteId);
          if (!linkedQuote) {
            setActionError('This quote is no longer available. Select another quote from the list.');
          }
          setSelectedQuote(linkedQuote ?? null);
        } else {
          setSelectedQuote((current) =>
            (current
              ? loadedQuotes.find(
                  (quote: Quote) => quote.id === current.id,
                )
              : null) ?? loadedQuotes[0] ?? null,
          );
        }
      } else {
        const data = await response.json().catch(() => ({}));
        setLoadError(
          typeof data.error === 'string' ? data.error : 'Could not load your quotes.',
        );
      }
    } catch (error) {
      console.error('Error fetching quotes:', error);
      setLoadError('Could not load your quotes. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const updateQuote = async (updatedQuote: Partial<Quote>) => {
    if (!selectedQuote) return;

    setActionError('');
    setActionNotice('');
    setSaving(true);
    try {
      const response = await fetch(`/api/quotes/${selectedQuote.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...updatedQuote,
          ...(updatedQuote.items?.length
            ? reconcileQuoteItems(updatedQuote.items, updatedQuote.scope ?? '')
            : {}),
        }),
      });

      if (response.ok) {
        const data = await response.json();
        setSelectedQuote(data.quote);
        await fetchQuotes();
        setEditing(false);
        setActionNotice('Quote draft saved.');
      } else {
        const data = await response.json().catch(() => ({}));
        setActionError(
          typeof data.error === 'string' ? data.error : 'Could not save the quote.',
        );
      }
    } catch (error) {
      console.error('Error updating quote:', error);
      setActionError('Could not save the quote. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const sendQuote = async () => {
    if (!selectedQuote) return;

    setActionError('');
    setActionNotice('');
    setSending(true);
    try {
      const response = await fetch(`/api/quotes/${selectedQuote.id}/send`, {
        method: 'POST',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setActionError(
          typeof data.error === 'string' ? data.error : 'Could not send the quote.',
        );
        return;
      }
      if (data.quote) {
        setSelectedQuote((current) =>
          current ? { ...current, ...data.quote } : current,
        );
      }
      await fetchQuotes();
      setActionNotice('Quote sent to the homeowner.');
    } catch (error) {
      console.error('Error sending quote:', error);
      setActionError('Could not send the quote. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const generateQuote = async (conversationId: string) => {
    try {
      const response = await fetch('/api/quotes/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          conversationId,
          contractorId: authUser?.id,
        }),
      });

      if (response.ok) {
        await fetchQuotes();
        alert('Quote generated successfully!');
      } else {
        alert('Failed to generate quote');
      }
    } catch (error) {
      console.error('Error generating quote:', error);
      alert('Error generating quote');
    }
  };

  const addItem = () => {
    if (!selectedQuote) return;
    
    const newItem: QuoteItem = {
      id: `temp-${Date.now()}`,
      description: 'New Item',
      quantity: 1,
      unitPrice: 0,
      totalPrice: 0,
      category: 'labor'
    };

    setSelectedQuote({
      ...selectedQuote,
      ...reconcileQuoteItems([...selectedQuote.items, newItem], selectedQuote.scope),
    });
  };

  const updateItem = (itemId: string, updates: Partial<QuoteItem>) => {
    if (!selectedQuote) return;

    const updatedItems = selectedQuote.items.map(item => {
      if (item.id === itemId) {
        return { ...item, ...updates };
      }
      return item;
    });

    setSelectedQuote({
      ...selectedQuote,
      ...reconcileQuoteItems(updatedItems, selectedQuote.scope),
    });
  };

  const removeItem = (itemId: string) => {
    if (!selectedQuote) return;
    
    const updatedItems = selectedQuote.items.filter(item => item.id !== itemId);
    setSelectedQuote({
      ...selectedQuote,
      ...reconcileQuoteItems(updatedItems, selectedQuote.scope),
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div>Loading quotes...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50" style={{ paddingBottom: 'calc(var(--bottom-nav-height, 64px) + env(safe-area-inset-bottom, 0px))' }}>
      <div className="max-w-7xl mx-auto py-6 px-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center mb-6">
          <h1 className="text-3xl font-bold text-gray-900">Quote Management</h1>
          <button
            onClick={() => router.push('/messages')}
            className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700"
          >
            Generate New Quote from Chat
          </button>
        </div>

        {actionError && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
          >
            {actionError}
          </div>
        )}
        {loadError && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            {loadError}{" "}
            <button type="button" className="font-semibold underline" onClick={() => void fetchQuotes()}>
              Retry
            </button>
          </div>
        )}
        {actionNotice && (
          <div
            role="status"
            className="mb-4 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800"
          >
            {actionNotice}
          </div>
        )}

        {quotes.length === 0 && !loadError ? (
          <div className="bg-white rounded-lg shadow p-8 text-center">
            <h2 className="text-xl font-semibold text-gray-900 mb-2">No quotes yet</h2>
            <p className="text-gray-600 mb-4">
              Start a conversation with a homeowner and use AI to generate your first quote.
            </p>
            <button
              onClick={() => router.push('/messages')}
              className="bg-rose-700 text-white px-6 py-2 rounded-md hover:bg-rose-800"
            >
              Go to Messages
            </button>
          </div>
        ) : quotes.length > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Quotes List */}
            <div className="lg:col-span-1">
              <div className="bg-white rounded-lg shadow">
                <div className="p-4 border-b border-gray-200">
                  <h2 className="text-lg font-semibold text-gray-900">Your Quotes</h2>
                </div>
                <div className="divide-y divide-gray-200 max-h-96 overflow-y-auto">
                  {quotes.map((quote) => {
                    const status = quote.status.toLowerCase();
                    return (
                      <button
                        type="button"
                        key={quote.id}
                        onClick={() => {
                         if (selectedQuote?.id !== quote.id) {
                           if (followUpDirty && !window.confirm('Discard your unsaved quote follow-up changes?')) return;
                           setFollowUpDirty(false);
                         }
                          setSelectedQuote(quote);
                          setActionError('');
                          if (window.innerWidth < 1024) {
                            detailsRef.current?.scrollIntoView({ block: 'start' });
                          }
                        }}
                        disabled={editing}
                        aria-pressed={selectedQuote?.id === quote.id}
                        className={`block w-full p-4 text-left ${editing ? 'cursor-not-allowed' : 'hover:bg-gray-50'} ${
                          selectedQuote?.id === quote.id ? 'bg-rose-50' : ''
                        }`}
                      >
                        <span className="flex justify-between items-start">
                          <span className="flex-1">
                            <span className="block text-sm font-semibold text-gray-900 truncate">
                              {quote.job.title}
                            </span>
                            <span className="block text-lg font-bold text-green-600">
                              ${quote.totalCost.toLocaleString()}
                            </span>
                            <span className={`inline-block px-2 py-1 rounded-full text-xs font-medium ${
                              status === 'sent' ? 'bg-rose-100 text-rose-900' :
                              status === 'accepted' ? 'bg-green-100 text-green-800' :
                              status === 'rejected' ? 'bg-red-100 text-red-800' :
                              'bg-gray-100 text-gray-800'
                            }`}>
                              {status.replace(/_/g, ' ')}
                            </span>
                          </span>
                        </span>
                        <span className="block text-xs text-gray-500 mt-2">
                          Created: {new Date(quote.createdAt).toLocaleDateString()}
                        </span>
                        {quote.aiAnalysis && (
                          <span className="flex items-center mt-2">
                            <span className="w-2 h-2 bg-purple-500 rounded-full mr-2"></span>
                            <span className="text-xs text-purple-600">AI Generated</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Quote Details */}
            <div ref={detailsRef} className="lg:col-span-2">
              {selectedQuote ? (
                <div className="bg-white rounded-lg shadow">
                  <div className="p-6 border-b border-gray-200">
                    <div className="flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-start">
                      <div>
                        <h2 className="text-2xl font-bold text-gray-900">{selectedQuote.job.title}</h2>
                        <p className="text-gray-600 mt-1">{selectedQuote.job.description}</p>
                        <p className="text-sm text-gray-500 mt-2">
                          Budget: {formatBudgetDisplay(selectedQuote.job.budget)} | Category: {selectedQuote.job.category}
                        </p>
                        <Link
                          href={`/messages?conversationId=${encodeURIComponent(
                            selectedQuote.conversation.id,
                          )}`}
                          className="inline-flex mt-3 rounded-lg border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
                        >
                          Message homeowner
                        </Link>
                        {!editing && ['draft', 'revision_requested'].includes(selectedQuote.status.toLowerCase()) && (
                          <button
                            type="button"
                            onClick={() =>
                              router.push(
                                `/contractor/quotes?assistantContractorQuote=${encodeURIComponent(selectedQuote.id)}`,
                              )
                            }
                            className="mt-2 inline-flex items-center gap-2 rounded-lg border border-brand/20 bg-brand/5 px-3 py-2 text-sm font-medium text-brand hover:bg-brand/10"
                          >
                            Ask AI for quote drafting help
                          </button>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {!editing && selectedQuote.status.toLowerCase() === 'draft' && (
                          <button
                            onClick={() => setEditing(true)}
                            className="bg-rose-700 text-white px-4 py-2 rounded-md hover:bg-rose-800"
                          >
                            Edit Quote
                          </button>
                        )}
                        {!editing && selectedQuote.status.toLowerCase() === 'revision_requested' && (
                          <button
                            onClick={() => setRevisionQuote(selectedQuote)}
                            className="bg-rose-700 text-white px-4 py-2 rounded-md hover:bg-rose-800"
                          >
                            Revise Quote
                          </button>
                        )}
                        {editing && (
                          <>
                            <button
                              onClick={() => {
                                setSelectedQuote(quotes.find(quote => quote.id === selectedQuote.id) ?? selectedQuote);
                                setEditing(false);
                              }}
                              disabled={saving}
                              className="bg-gray-600 text-white px-4 py-2 rounded-md hover:bg-gray-700"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={() => updateQuote(selectedQuote)}
                              disabled={saving}
                              className="bg-green-600 text-white px-4 py-2 rounded-md hover:bg-green-700 disabled:opacity-50"
                            >
                              {saving ? 'Saving...' : 'Save Changes'}
                            </button>
                          </>
                        )}
                        {!editing && selectedQuote.status.toLowerCase() === 'draft' && (
                          <button
                            onClick={sendQuote}
                            disabled={sending}
                            className="bg-purple-600 text-white px-4 py-2 rounded-md hover:bg-purple-700 disabled:opacity-50"
                          >
                            {sending ? 'Sending...' : 'Send Quote'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="p-6 space-y-6">
                    <QuoteFollowUp key={selectedQuote.id} quoteId={selectedQuote.id} onDirtyChange={setFollowUpDirty} />
                    {/* Quote Summary */}
                    <div>
                      <h3 className="text-lg font-semibold text-gray-900 mb-3">Quote Summary</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="bg-rose-50 p-4 rounded-lg">
                          <p className="text-sm text-rose-700 font-medium">Labor Cost</p>
                          <p className="text-2xl font-bold text-rose-950">
                            ${selectedQuote.laborCost.toLocaleString()}
                          </p>
                        </div>
                        <div className="bg-green-50 p-4 rounded-lg">
                          <p className="text-sm text-green-600 font-medium">Material Cost</p>
                          <p className="text-2xl font-bold text-green-900">
                            ${selectedQuote.materialCost.toLocaleString()}
                          </p>
                        </div>
                        <div className="bg-purple-50 p-4 rounded-lg">
                          <p className="text-sm text-purple-600 font-medium">Total Cost</p>
                          <p className="text-2xl font-bold text-purple-900">
                            ${selectedQuote.totalCost.toLocaleString()}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Quote Description */}
                    <div>
                      <h3 className="text-lg font-semibold text-gray-900 mb-3">Description</h3>
                      {editing ? (
                        <textarea
                          value={selectedQuote.description}
                          onChange={(e) => setSelectedQuote({ ...selectedQuote, description: e.target.value })}
                          className="w-full p-3 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                          rows={3}
                        />
                      ) : (
                        <p className="text-gray-700 p-3 bg-gray-50 rounded-md">
                          {selectedQuote.description}
                        </p>
                      )}
                    </div>

                    {/* Scope of Work */}
                    <div>
                      <h3 className="text-lg font-semibold text-gray-900 mb-3">Scope of Work</h3>
                      {editing ? (
                        <textarea
                          value={selectedQuote.scope}
                          onChange={(e) => setSelectedQuote({ ...selectedQuote, scope: e.target.value })}
                          className="w-full p-3 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                          rows={4}
                        />
                      ) : (
                        <p className="text-gray-700 p-3 bg-gray-50 rounded-md whitespace-pre-wrap">
                          {selectedQuote.scope}
                        </p>
                      )}
                    </div>

                    {/* Quote Items */}
                    <div>
                      <div className="flex justify-between items-center mb-3">
                        <h3 className="text-lg font-semibold text-gray-900">Quote Items</h3>
                        {editing && (
                          <button
                            onClick={addItem}
                            className="bg-rose-700 text-white px-3 py-1 rounded-md hover:bg-rose-800 text-sm"
                          >
                            Add Item
                          </button>
                        )}
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full block sm:table sm:min-w-full sm:divide-y sm:divide-gray-200">
                          <thead className="hidden sm:table-header-group bg-gray-50">
                            <tr>
                              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                Description
                              </th>
                              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                Category
                              </th>
                              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                Qty
                              </th>
                              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                Unit Price
                              </th>
                              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                Total
                              </th>
                              {editing && (
                                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                                  Actions
                                </th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="block sm:table-row-group bg-white">
                            {selectedQuote.items.map((item) => (
                              <tr key={item.id} className="block mb-3 rounded-lg border p-3 sm:table-row sm:mb-0 sm:rounded-none sm:border-0 sm:border-b sm:p-0">
                                <td className="block py-2 sm:table-cell sm:px-6 sm:py-4">
                                  <span className="block text-xs text-gray-500 sm:hidden">Description</span>
                                  {editing ? (
                                    <input
                                      type="text"
                                      value={item.description}
                                      onChange={(e) => updateItem(item.id, { description: e.target.value })}
                                      className="w-full p-2 border border-gray-300 rounded-md"
                                    />
                                  ) : (
                                    <span className="text-sm text-gray-900">{item.description}</span>
                                  )}
                                </td>
                                <td className="block py-2 sm:table-cell sm:px-6 sm:py-4">
                                  <span className="block text-xs text-gray-500 sm:hidden">Category</span>
                                  {editing ? (
                                    <select
                                      value={item.category === 'material' ? 'materials' : item.category}
                                      onChange={(e) => updateItem(item.id, { category: e.target.value })}
                                      className="p-2 border border-gray-300 rounded-md"
                                    >
                                      <option value="labor">Labor</option>
                                      <option value="materials">Materials</option>
                                      <option value="permits">Permits</option>
                                      <option value="other">Other</option>
                                    </select>
                                  ) : (
                                    <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
                                      item.category === 'labor' ? 'bg-rose-100 text-rose-900' : 'bg-green-100 text-green-800'
                                    }`}>
                                      {item.category}
                                    </span>
                                  )}
                                </td>
                                <td className="block py-2 sm:table-cell sm:px-6 sm:py-4">
                                  <span className="block text-xs text-gray-500 sm:hidden">Quantity</span>
                                  {editing ? (
                                    <input
                                      type="number"
                                      value={item.quantity}
                                      onChange={(e) => updateItem(item.id, { quantity: Number(e.target.value) })}
                                      className="w-20 p-2 border border-gray-300 rounded-md"
                                      min="1"
                                    />
                                  ) : (
                                    <span className="text-sm text-gray-900">{item.quantity}</span>
                                  )}
                                </td>
                                <td className="block py-2 sm:table-cell sm:px-6 sm:py-4">
                                  <span className="block text-xs text-gray-500 sm:hidden">Unit Price</span>
                                  {editing ? (
                                    <input
                                      type="number"
                                      value={item.unitPrice}
                                      onChange={(e) => updateItem(item.id, { unitPrice: Number(e.target.value) })}
                                      className="w-24 p-2 border border-gray-300 rounded-md"
                                      min="0"
                                      step="0.01"
                                    />
                                  ) : (
                                    <span className="text-sm text-gray-900">${item.unitPrice.toFixed(2)}</span>
                                  )}
                                </td>
                                <td className="block py-2 sm:table-cell sm:px-6 sm:py-4">
                                  <span className="block text-xs text-gray-500 sm:hidden">Total</span>
                                  <span className="text-sm font-medium text-gray-900">
                                    ${item.totalPrice.toFixed(2)}
                                  </span>
                                </td>
                                {editing && (
                                  <td className="block py-2 sm:table-cell sm:px-6 sm:py-4">
                                    <button
                                      onClick={() => removeItem(item.id)}
                                      className="text-red-600 hover:text-red-900 text-sm"
                                    >
                                      Remove
                                    </button>
                                  </td>
                                )}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* AI Analysis (if available) */}
                    {selectedQuote.aiAnalysis && (
                      <div>
                        <h3 className="text-lg font-semibold text-gray-900 mb-3">AI Analysis</h3>
                        <div className="bg-purple-50 p-4 rounded-lg">
                          <p className="text-sm text-purple-700 mb-2">
                            <strong>Confidence Score:</strong> {(selectedQuote.confidenceScore * 100).toFixed(1)}%
                          </p>
                          <p className="text-sm text-purple-700 mb-2">
                            <strong>Analysis:</strong>
                          </p>
                          <p className="text-sm text-purple-800">{selectedQuote.aiAnalysis}</p>
                          {selectedQuote.extractedRequirements && (
                            <>
                              <p className="text-sm text-purple-700 mt-3 mb-2">
                                <strong>Extracted Requirements:</strong>
                              </p>
                              <p className="text-sm text-purple-800">{selectedQuote.extractedRequirements}</p>
                            </>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-white rounded-lg shadow p-8 text-center">
                  <h2 className="text-xl font-semibold text-gray-900 mb-2">Select a quote</h2>
                  <p className="text-gray-600">Choose a quote from the list to view and edit details.</p>
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
      {revisionQuote && authUser && (
        <LiveQuoteBuilder
          conversationId={revisionQuote.conversation.id}
          contractorId={authUser.id}
          jobTitle={revisionQuote.job.title}
          jobId={revisionQuote.job.id}
          homeownerId={revisionQuote.conversation.homeownerId}
          isMarketplaceTestJob={revisionQuote.job.isSeeded}
          reviseQuoteId={revisionQuote.id}
          onClose={() => {
            setRevisionQuote(null);
            void fetchQuotes();
          }}
          onQuoteSent={() => {
            setRevisionQuote(null);
            void fetchQuotes();
          }}
        />
      )}
    </div>
  );
}