import { useState, useEffect, useCallback, useMemo } from 'react'
import toast from 'react-hot-toast'
import api from '../../lib/api'

const DEFAULT_DISCLAIMER =
  'Chef Bems provides nutritional guidance only — always consult your doctor or registered dietitian for medical treatment.'

const EMPTY_FORM = {
  condition_name: '',
  aliases: '',
  summary: '',
  recommended_foods: '',
  recommended_product_ids: [],
  foods_to_avoid: '',
  meal_suggestions: '',
  preparation_tips: '',
  safety_disclaimer: DEFAULT_DISCLAIMER,
  priority: 5,
  is_active: true,
}

function Modal({ show, onClose, title, children, maxWidth = 760 }) {
  if (!show) return null
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.5)',
        zIndex: 1050,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 12,
          width: '100%',
          maxWidth,
          maxHeight: '90vh',
          overflowY: 'auto',
          boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            background: '#1e293b',
            color: '#fff',
            padding: '16px 20px',
            borderRadius: '12px 12px 0 0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span className="fw-semibold">{title}</span>
          <button className="btn-close btn-close-white btn-sm" onClick={onClose} />
        </div>
        <div style={{ padding: 24 }}>{children}</div>
      </div>
    </div>
  )
}

export default function HealthPrescriptions() {
  const [rows, setRows] = useState([])
  const [customerRows, setCustomerRows] = useState([])
  const [activeTab, setActiveTab] = useState('rules') // 'rules' | 'customers'
  const [products, setProducts] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [search, setSearch] = useState('')
  const [prodSearch, setProdSearch] = useState('')
  const [modalMode, setModalMode] = useState(null) // null | 'add' | 'edit'
  const [editingId, setEditingId] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)

  const load = useCallback(() => {
    setLoading(true)
    Promise.all([
      api.get('/admin/chef-bems/health-prescriptions', {
        params: { search: search || undefined },
      }),
      api.get('/admin/chef-bems/customer-prescriptions', {
        params: { search: search || undefined },
      }),
    ])
      .then(([rulesRes, custRes]) => {
        setRows(rulesRes.data?.prescriptions || [])
        setCustomerRows(custRes.data?.prescriptions || [])
      })
      .catch(() => toast.error('Failed to load health prescriptions'))
      .finally(() => setLoading(false))
  }, [search])

  useEffect(() => {
    const t = setTimeout(load, 250)
    return () => clearTimeout(t)
  }, [load])

  useEffect(() => {
    api
      .get('/admin/products', { params: { limit: 250, status: 'active' } })
      .then((res) => setProducts(res.data?.products || res.data?.rows || []))
      .catch(() => {})
  }, [])

  const productMap = useMemo(() => {
    const map = new Map()
    products.forEach((p) => map.set(p.id, p))
    return map
  }, [products])

  const filteredProducts = useMemo(() => {
    const q = prodSearch.trim().toLowerCase()
    if (!q) return products.slice(0, 20)
    return products
      .filter((p) => (p.name || '').toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q))
      .slice(0, 25)
  }, [products, prodSearch])

  const openAdd = () => {
    setForm(EMPTY_FORM)
    setProdSearch('')
    setEditingId(null)
    setModalMode('add')
  }

  const openEdit = (item) => {
    setForm({
      condition_name: item.condition_name || '',
      aliases: item.aliases || '',
      summary: item.summary || '',
      recommended_foods: item.recommended_foods || '',
      recommended_product_ids: Array.isArray(item.recommended_product_ids) ? item.recommended_product_ids : [],
      foods_to_avoid: item.foods_to_avoid || '',
      meal_suggestions: item.meal_suggestions || '',
      preparation_tips: item.preparation_tips || '',
      safety_disclaimer: item.safety_disclaimer || DEFAULT_DISCLAIMER,
      priority: item.priority ?? 5,
      is_active: item.is_active !== false,
    })
    setProdSearch('')
    setEditingId(item.id)
    setModalMode('edit')
  }

  const toggleProduct = (id) => {
    setForm((prev) => {
      const exists = prev.recommended_product_ids.includes(id)
      return {
        ...prev,
        recommended_product_ids: exists
          ? prev.recommended_product_ids.filter((x) => x !== id)
          : [...prev.recommended_product_ids, id],
      }
    })
  }

  async function handleSave() {
    if (!form.condition_name.trim()) {
      return toast.error('Health condition name is required')
    }
    if (!form.recommended_foods.trim() && form.recommended_product_ids.length === 0) {
      return toast.error('Add recommended foods or link at least one store product')
    }

    setSaving(true)
    try {
      if (modalMode === 'add') {
        await api.post('/admin/chef-bems/health-prescriptions', form)
        toast.success('Health food prescription added')
      } else {
        await api.put(`/admin/chef-bems/health-prescriptions/${editingId}`, form)
        toast.success('Health food prescription updated')
      }
      setModalMode(null)
      setForm(EMPTY_FORM)
      load()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save prescription')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id) {
    setSaving(true)
    try {
      await api.delete(`/admin/chef-bems/health-prescriptions/${id}`)
      toast.success('Health prescription deleted')
      setDeleteTarget(null)
      load()
    } catch {
      toast.error('Failed to delete prescription')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ fontFamily: 'Inter,system-ui,sans-serif', padding: '24px 28px' }}>
      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, marginBottom: 20 }}>
        <div>
          <h4 className="fw-bold mb-1" style={{ color: '#0f172a' }}>
            Chef Bems — Health Food Prescriptions
          </h4>
          <p className="text-muted mb-0" style={{ fontSize: 13 }}>
            Curate condition-specific food prescriptions, foods to avoid, and linked BemsFarms products so Chef Bems (and n8n) can prescribe accurate nutrition to customers with health challenges.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <input
            type="search"
            className="form-control"
            style={{ width: 240 }}
            placeholder="Search condition or customer..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button type="button" className="btn btn-success fw-semibold" onClick={openAdd}>
            + Add Health Prescription
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button
          type="button"
          className={`btn btn-sm fw-semibold ${activeTab === 'rules' ? 'btn-dark' : 'btn-outline-secondary'}`}
          onClick={() => setActiveTab('rules')}
        >
          Condition Rules ({rows.length})
        </button>
        <button
          type="button"
          className={`btn btn-sm fw-semibold ${activeTab === 'customers' ? 'btn-dark' : 'btn-outline-secondary'}`}
          onClick={() => setActiveTab('customers')}
        >
          Saved Customer Prescriptions ({customerRows.length})
        </button>
      </div>

      {/* Table Card */}
      <div className="card border-0 shadow-sm">
        <div className="table-responsive">
          {activeTab === 'customers' ? (
            <table className="table table-hover align-middle mb-0">
              <thead className="table-light">
                <tr>
                  <th>Customer</th>
                  <th>Condition</th>
                  <th>Prescribed Foods</th>
                  <th>Last Advice Snapshot</th>
                  <th>Source &amp; Updated</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5} className="text-center py-5 text-muted">
                      Loading saved customer prescriptions...
                    </td>
                  </tr>
                ) : customerRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="text-center py-5 text-muted">
                      No customer health prescriptions saved yet. When customers ask Chef Bems about a health condition, it is automatically saved here for future memory.
                    </td>
                  </tr>
                ) : (
                  customerRows.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div className="fw-bold text-dark">{c.customer_name || `User #${c.user_id}`}</div>
                        <div className="text-muted" style={{ fontSize: 12 }}>{c.customer_email || ''}</div>
                      </td>
                      <td>
                        <span className="badge bg-success-subtle text-success fw-semibold">{c.condition_name}</span>
                      </td>
                      <td style={{ maxWidth: 260, fontSize: 13 }}>{c.recommended_foods || '—'}</td>
                      <td style={{ maxWidth: 320, fontSize: 12 }} className="text-muted">
                        {c.ai_advice_snapshot ? `${c.ai_advice_snapshot.slice(0, 140)}${c.ai_advice_snapshot.length > 140 ? '…' : ''}` : '—'}
                      </td>
                      <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                        <span className="badge bg-light text-dark border me-1">{c.source || 'chef_bems'}</span>
                        <div className="text-muted mt-1">
                          {c.last_prescribed_at ? new Date(c.last_prescribed_at).toLocaleString('en-NG') : '—'}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
          <table className="table table-hover align-middle mb-0">
            <thead className="table-light">
              <tr>
                <th>Condition &amp; Keywords</th>
                <th>Recommended Foods &amp; Linked Products</th>
                <th>Foods to Avoid</th>
                <th>Status</th>
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="text-center py-5 text-muted">
                    Loading health prescriptions...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="text-center py-5 text-muted">
                    No health food prescriptions yet. Click <strong>+ Add Health Prescription</strong> to teach Chef Bems your first condition guide.
                  </td>
                </tr>
              ) : (
                rows.map((item) => (
                  <tr key={item.id}>
                    <td style={{ minWidth: 200 }}>
                      <div className="fw-bold text-dark">{item.condition_name}</div>
                      {item.aliases && (
                        <div className="text-muted" style={{ fontSize: 12 }}>
                          Keywords: {item.aliases}
                        </div>
                      )}
                      <span className="badge bg-light text-dark border mt-1" style={{ fontSize: 11 }}>
                        Priority {item.priority ?? 5}
                      </span>
                    </td>
                    <td style={{ maxWidth: 320 }}>
                      {item.recommended_foods && (
                        <div style={{ fontSize: 13 }} className="text-dark mb-1">
                          {item.recommended_foods}
                        </div>
                      )}
                      {Array.isArray(item.recommended_products) && item.recommended_products.length > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {item.recommended_products.map((p) => (
                            <span
                              key={p.id}
                              className="badge"
                              style={{ background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', fontWeight: 600 }}
                            >
                              {p.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ maxWidth: 240, fontSize: 13 }} className="text-danger">
                      {item.foods_to_avoid || <span className="text-muted">—</span>}
                    </td>
                    <td>
                      {item.is_active !== false ? (
                        <span className="badge bg-success-subtle text-success">Active</span>
                      ) : (
                        <span className="badge bg-secondary-subtle text-secondary">Paused</span>
                      )}
                    </td>
                    <td className="text-end" style={{ whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary me-2"
                        onClick={() => openEdit(item)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        onClick={() => setDeleteTarget(item)}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          )}
        </div>
      </div>

      {/* Add / Edit Modal */}
      <Modal
        show={modalMode !== null}
        onClose={() => setModalMode(null)}
        title={modalMode === 'add' ? 'Add Health Food Prescription' : 'Edit Health Food Prescription'}
      >
        <div className="row g-3">
          <div className="col-md-7">
            <label className="form-label fw-semibold">Health Condition *</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. Type 2 Diabetes, Hypertension, Gastric Ulcer"
              value={form.condition_name}
              onChange={(e) => setForm({ ...form, condition_name: e.target.value })}
            />
          </div>

          <div className="col-md-3">
            <label className="form-label fw-semibold">Priority (1-10)</label>
            <input
              type="number"
              className="form-control"
              min={1}
              max={10}
              value={form.priority}
              onChange={(e) => setForm({ ...form, priority: parseInt(e.target.value, 10) || 5 })}
            />
          </div>

          <div className="col-md-2 d-flex align-items-end pb-2">
            <div className="form-check form-switch">
              <input
                type="checkbox"
                className="form-check-input"
                id="hpActive"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              <label className="form-check-label fw-medium" htmlFor="hpActive">
                Active
              </label>
            </div>
          </div>

          <div className="col-12">
            <label className="form-label fw-semibold">Trigger Keywords / Aliases (comma-separated)</label>
            <input
              type="text"
              className="form-control"
              placeholder="e.g. diabetes, high blood sugar, sugar level, diabetic"
              value={form.aliases}
              onChange={(e) => setForm({ ...form, aliases: e.target.value })}
            />
            <small className="text-muted">Chef Bems matches these words in customer messages automatically.</small>
          </div>

          <div className="col-12">
            <label className="form-label fw-semibold">Nutritional Strategy Overview</label>
            <textarea
              rows={2}
              className="form-control"
              placeholder="Brief nutritional goal for this condition..."
              value={form.summary}
              onChange={(e) => setForm({ ...form, summary: e.target.value })}
            />
          </div>

          <div className="col-md-6">
            <label className="form-label fw-semibold">Recommended Foods &amp; Ingredients *</label>
            <textarea
              rows={3}
              className="form-control"
              placeholder="e.g. Ofada rice, Unripe plantain, Brown beans, Ugu leaves, Okra, Ginger"
              value={form.recommended_foods}
              onChange={(e) => setForm({ ...form, recommended_foods: e.target.value })}
            />
          </div>

          <div className="col-md-6">
            <label className="form-label fw-semibold text-danger">Foods to Avoid / Limit</label>
            <textarea
              rows={3}
              className="form-control"
              placeholder="e.g. Refined white sugar, sugary drinks, excess salt, deep-fried foods"
              value={form.foods_to_avoid}
              onChange={(e) => setForm({ ...form, foods_to_avoid: e.target.value })}
            />
          </div>

          {/* Link Store Products */}
          <div className="col-12">
            <label className="form-label fw-semibold">
              Link BemsFarms Products (Add-to-Cart Prescriptions)
            </label>
            {form.recommended_product_ids.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                {form.recommended_product_ids.map((id) => {
                  const p = productMap.get(id)
                  return (
                    <span
                      key={id}
                      className="badge d-inline-flex align-items-center gap-1"
                      style={{ background: '#143c2d', color: '#fff', padding: '6px 10px', fontSize: 12 }}
                    >
                      {p ? p.name : `Product #${id}`}
                      <button
                        type="button"
                        className="btn-close btn-close-white ms-1"
                        style={{ fontSize: 9 }}
                        onClick={() => toggleProduct(id)}
                      />
                    </span>
                  )
                })}
              </div>
            )}
            <input
              type="search"
              className="form-control mb-2"
              placeholder="Search store products to link..."
              value={prodSearch}
              onChange={(e) => setProdSearch(e.target.value)}
            />
            <div
              style={{
                maxHeight: 150,
                overflowY: 'auto',
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                padding: 6,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
              }}
            >
              {filteredProducts.map((p) => {
                const selected = form.recommended_product_ids.includes(p.id)
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => toggleProduct(p.id)}
                    className={`btn btn-sm ${selected ? 'btn-success' : 'btn-outline-secondary'}`}
                    style={{ fontSize: 12 }}
                  >
                    {selected ? '✓ ' : '+ '}
                    {p.name}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="col-md-6">
            <label className="form-label fw-semibold">Suggested Meals / Dishes</label>
            <textarea
              rows={2}
              className="form-control"
              placeholder="e.g. Unripe plantain pottage with ugu, Brown beans & vegetable stew"
              value={form.meal_suggestions}
              onChange={(e) => setForm({ ...form, meal_suggestions: e.target.value })}
            />
          </div>

          <div className="col-md-6">
            <label className="form-label fw-semibold">Preparation &amp; Portion Tips</label>
            <textarea
              rows={2}
              className="form-control"
              placeholder="e.g. Steam or boil; pair carbs with fiber-rich vegetables"
              value={form.preparation_tips}
              onChange={(e) => setForm({ ...form, preparation_tips: e.target.value })}
            />
          </div>

          <div className="col-12">
            <label className="form-label fw-semibold">Safety / Medical Disclaimer</label>
            <input
              type="text"
              className="form-control"
              value={form.safety_disclaimer}
              onChange={(e) => setForm({ ...form, safety_disclaimer: e.target.value })}
            />
          </div>
        </div>

        <div className="d-flex justify-content-end gap-2 mt-4">
          <button type="button" className="btn btn-light" onClick={() => setModalMode(null)}>
            Cancel
          </button>
          <button type="button" className="btn btn-success fw-semibold" disabled={saving} onClick={handleSave}>
            {saving ? 'Saving...' : modalMode === 'add' ? 'Create Prescription' : 'Save Changes'}
          </button>
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        show={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Health Prescription"
        maxWidth={420}
      >
        <p className="mb-4">
          Are you sure you want to delete the food prescription for{' '}
          <strong>{deleteTarget?.condition_name}</strong>?
        </p>
        <div className="d-flex justify-content-end gap-2">
          <button type="button" className="btn btn-light" onClick={() => setDeleteTarget(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={saving}
            onClick={() => handleDelete(deleteTarget.id)}
          >
            {saving ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </Modal>
    </div>
  )
}
