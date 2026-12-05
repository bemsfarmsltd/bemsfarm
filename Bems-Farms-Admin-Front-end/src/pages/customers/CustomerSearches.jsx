import { useEffect, useState, useCallback } from 'react'
import { Link } from 'react-router-dom'
import api from '../../lib/api'

function formatDateTime(ts) {
  if (!ts) return '—'
  try {
    return new Date(ts).toLocaleString('en-NG', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

function HeatBar({ value, max, colorOverride }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0
  const color = colorOverride || (pct >= 66 ? '#dc2626' : pct >= 33 ? '#f59e0b' : '#2563eb')
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div style={{ flex: 1, height: 6, borderRadius: 3, background: '#f1f5f9', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 3, transition: 'width .4s' }} />
      </div>
      <span style={{ fontSize: 12, fontWeight: 700, color, minWidth: 28 }}>{value}</span>
    </div>
  )
}

export default function CustomerSearches() {
  const [data, setData] = useState({
    summary: { total_searches: 0, unique_queries: 0, zero_result_searches: 0, zero_result_queries: 0 },
    zeroResultGaps: [],
    topSearches: [],
    recentSearches: [],
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [days, setDays] = useState('30')
  const [queryFilter, setQueryFilter] = useState('')
  const [activeTab, setActiveTab] = useState('gaps') // 'gaps' | 'top' | 'recent'

  const loadSearches = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ days })
      if (queryFilter.trim()) params.set('q', queryFilter.trim())
      const res = await api.get(`/telemetry/search-summary?${params.toString()}`)
      setData({
        summary: res.data?.summary || { total_searches: 0, unique_queries: 0, zero_result_searches: 0, zero_result_queries: 0 },
        zeroResultGaps: res.data?.zeroResultGaps || [],
        topSearches: res.data?.topSearches || [],
        recentSearches: res.data?.recentSearches || [],
      })
    } catch {
      setError('Customer search data could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [days, queryFilter])

  useEffect(() => {
    loadSearches()
  }, [loadSearches])

  const { summary, zeroResultGaps, topSearches, recentSearches } = data
  const maxGap = Math.max(...zeroResultGaps.map((r) => Number(r.search_count || 0)), 1)
  const maxTop = Math.max(...topSearches.map((r) => Number(r.search_count || 0)), 1)

  return (
    <div style={{ fontFamily: 'Inter,system-ui,sans-serif', padding: '28px 32px' }}>
      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 24 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0f172a' }}>
            Customer Search Insights
          </h1>
          <p style={{ margin: '6px 0 0', color: '#64748b', fontSize: 14 }}>
            See what customers searched for on the storefront — especially items they wanted that returned zero results.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="search"
            value={queryFilter}
            onChange={(e) => setQueryFilter(e.target.value)}
            placeholder="Filter search term..."
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              fontSize: 13,
              minWidth: 200,
              outline: 'none',
            }}
          />
          <select
            value={days}
            onChange={(e) => setDays(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              fontSize: 13,
              background: '#fff',
              fontWeight: 600,
              color: '#0f172a',
            }}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
          </select>
          <button
            type="button"
            onClick={loadSearches}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: '1px solid #143c2d',
              background: '#143c2d',
              color: '#fff',
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '16px 20px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Total Searches</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#0f172a', marginTop: 6 }}>{summary.total_searches || 0}</div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '16px 20px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Unique Search Terms</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#0f172a', marginTop: 6 }}>{summary.unique_queries || 0}</div>
        </div>
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 12, padding: '16px 20px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#dc2626', textTransform: 'uppercase' }}>Zero-Result Searches</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#b91c1c', marginTop: 6 }}>{summary.zero_result_searches || 0}</div>
        </div>
        <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, padding: '16px 20px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#d97706', textTransform: 'uppercase' }}>Missing Products Found</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#b45309', marginTop: 6 }}>{summary.zero_result_queries || 0}</div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 18, flexWrap: 'wrap' }}>
        {[
          { key: 'gaps', label: `Unmet Demand (0 Results) (${zeroResultGaps.length})` },
          { key: 'top', label: `Top Searched Keywords (${topSearches.length})` },
          { key: 'recent', label: `Recent Search Log (${recentSearches.length})` },
        ].map((tab) => {
          const active = activeTab === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              style={{
                padding: '9px 16px',
                borderRadius: 999,
                border: active ? '1px solid #143c2d' : '1px solid #cbd5e1',
                background: active ? '#143c2d' : '#fff',
                color: active ? '#fff' : '#334155',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: 16, color: '#dc2626', fontSize: 13, marginBottom: 20 }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 48, textAlign: 'center', color: '#64748b' }}>
          Loading customer search analytics...
        </div>
      ) : (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
          {activeTab === 'gaps' && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Searched Item</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, width: 180 }}>Demand Frequency</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Logged-in Users</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Guest Searches</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Last Searched</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {zeroResultGaps.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: 36, textAlign: 'center', color: '#94a3b8' }}>
                        No zero-result searches recorded in this period yet.
                      </td>
                    </tr>
                  ) : (
                    zeroResultGaps.map((row) => (
                      <tr key={row.normalized_query} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0f172a' }}>
                          {row.display_query || row.normalized_query}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <HeatBar value={row.search_count} max={maxGap} colorOverride="#dc2626" />
                        </td>
                        <td style={{ padding: '12px 16px', color: '#334155' }}>{row.unique_customers}</td>
                        <td style={{ padding: '12px 16px', color: '#64748b' }}>{row.guest_searches}</td>
                        <td style={{ padding: '12px 16px', color: '#64748b' }}>{formatDateTime(row.last_searched_at)}</td>
                        <td style={{ padding: '12px 16px', textAlign: 'right' }}>
                          <Link
                            to={`/products/add?name=${encodeURIComponent(row.display_query || row.normalized_query)}`}
                            style={{
                              display: 'inline-block',
                              padding: '6px 12px',
                              borderRadius: 6,
                              background: '#143c2d',
                              color: '#fff',
                              fontWeight: 700,
                              fontSize: 12,
                              textDecoration: 'none',
                            }}
                          >
                            + Add Product
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'top' && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Search Query</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700, width: 180 }}>Total Searches</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Avg Results</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Zero-Result Hits</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Unique Users</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Last Searched</th>
                  </tr>
                </thead>
                <tbody>
                  {topSearches.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: 36, textAlign: 'center', color: '#94a3b8' }}>
                        No customer searches recorded in this period yet.
                      </td>
                    </tr>
                  ) : (
                    topSearches.map((row) => (
                      <tr key={row.normalized_query} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0f172a' }}>
                          {row.display_query || row.normalized_query}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <HeatBar value={row.search_count} max={maxTop} />
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span
                            style={{
                              background: Number(row.avg_results) === 0 ? '#fef2f2' : '#f0fdf4',
                              color: Number(row.avg_results) === 0 ? '#dc2626' : '#16a34a',
                              borderRadius: 6,
                              padding: '3px 9px',
                              fontWeight: 700,
                              fontSize: 12,
                            }}
                          >
                            {row.avg_results} results
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', color: Number(row.zero_result_count) > 0 ? '#dc2626' : '#64748b', fontWeight: 600 }}>
                          {row.zero_result_count}
                        </td>
                        <td style={{ padding: '12px 16px', color: '#334155' }}>{row.unique_customers}</td>
                        <td style={{ padding: '12px 16px', color: '#64748b' }}>{formatDateTime(row.last_searched_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === 'recent' && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Query</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Results</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Customer</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Source</th>
                    <th style={{ padding: '12px 16px', fontWeight: 700 }}>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {recentSearches.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ padding: 36, textAlign: 'center', color: '#94a3b8' }}>
                        No recent searches recorded in this period yet.
                      </td>
                    </tr>
                  ) : (
                    recentSearches.map((row) => (
                      <tr key={row.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '12px 16px', fontWeight: 700, color: '#0f172a' }}>{row.query}</td>
                        <td style={{ padding: '12px 16px' }}>
                          <span
                            style={{
                              background: Number(row.results_count) === 0 ? '#fef2f2' : '#f0fdf4',
                              color: Number(row.results_count) === 0 ? '#dc2626' : '#16a34a',
                              borderRadius: 6,
                              padding: '3px 9px',
                              fontWeight: 700,
                              fontSize: 12,
                            }}
                          >
                            {row.results_count}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', color: '#334155' }}>
                          {row.customer_name ? (
                            <span>{row.customer_name} <span style={{ color: '#94a3b8', fontSize: 12 }}>({row.customer_email})</span></span>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>Guest Visitor</span>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px', color: '#64748b' }}>{row.source}</td>
                        <td style={{ padding: '12px 16px', color: '#64748b' }}>{formatDateTime(row.created_at)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
