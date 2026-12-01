import { useState } from 'react';
import api from '../api';
import { Send, Search, X, RefreshCw, AlertCircle, CheckCircle2 } from 'lucide-react';

export default function ManualInput() {
  const [text, setText] = useState('');
  const [previews, setPreviews] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [classTypes, setClassTypes] = useState<Record<number, string>>({});

  // Load from local storage
  useState(() => {
    const saved = localStorage.getItem('manualInputDraft');
    if (saved) setText(saved);
  });

  const handleTextChange = (val: string) => {
    setText(val);
    localStorage.setItem('manualInputDraft', val);
  };

  const handleClear = () => {
    setText('');
    localStorage.removeItem('manualInputDraft');
    setPreviews(null);
    setError(null);
    setSuccess(null);
  };

  const handleParse = async () => {
    if (!text.trim()) return;
    setLoading(true);
    setError(null);
    setSuccess(null);
    setPreviews(null);
    try {
      const res = await api.post('/api/parse', { text });
      setPreviews(res.data);
      // Auto-detect section
      const initialTypes: any = {};
      res.data.forEach((p: any, idx: number) => {
        if (p.autoSection) {
          initialTypes[idx] = p.autoSection;
        } else {
          const raw = p.parsed.subjectRaw.toLowerCase();
          const availableSections = p.sections.map((s: any) => s.name);
          let bestMatch = availableSections.find((s: string) => 
            (raw.includes('лаб') && (s.toLowerCase().includes('лаб') || s.toLowerCase().includes('лз'))) ||
            (raw.includes('пр') && s.toLowerCase().includes('пр'))
          );
          initialTypes[idx] = bestMatch || availableSections[0] || 'Лекції';
        }
      });
      setClassTypes(initialTypes);
    } catch (err: any) {
      const detail = err.response?.data?.error || err.code || err.message;
      setError(`Помилка парсингу: ${detail}`);
      console.error('Parse error:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!previews || !previews.length) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.post('/api/submit', { text, classTypes });
      const results = res.data.results || [];
      
      const errors = results.filter((r: any) => r.error || (r.errors && r.errors.length > 0));
      const successCount = results.filter((r: any) => r.success && (!r.errors || r.errors.length === 0)).length;
      
      if (errors.length > 0) {
        const errorMsg = errors.map((e: any) => e.error || e.errors?.join(', ')).join('; ');
        setError(`Записано: ${successCount}. Проблеми: ${errorMsg}`);
      } else {
        setSuccess(`Оброблено пар: ${results.length}. Записано: ${successCount}`);
      }
      setPreviews(null);
      setText('');
    } catch (err: any) {
      const detail = err.response?.data?.error || err.code || err.message;
      setError(`Помилка відправки: ${detail}`);
      console.error('Submit error:', err);
    } finally {
      setLoading(false);
    }
  };

  const hasSendable = previews && previews.some(p => p.hasSpreadsheet || p.parsed.isUnknown);

  return (
    <div>
      <h1 className="page-title">Ручний ввід</h1>
      <p className="page-subtitle">Вставте одне або декілька повідомлень з Telegram (можна всі разом)</p>

      {error && (
        <div className="alert alert-error">
          <AlertCircle size={16} style={{ display: 'inline', marginRight: 8, verticalAlign: 'middle' }} />
          {error}
        </div>
      )}
      {success && (
        <div className="alert alert-success">
          <CheckCircle2 size={16} style={{ display: 'inline', marginRight: 8, verticalAlign: 'middle' }} />
          {success}
        </div>
      )}

      <div className="grid-2">
        <div className="card">
          <div className="card-title">Повідомлення</div>
          <textarea 
            className="input" 
            style={{ height: 200, width: '100%', marginBottom: 16 }}
            placeholder="Вставте повідомлення сюди..."
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 12 }}>
            <button className="btn btn-primary" onClick={handleParse} disabled={loading || !text.trim()}>
              {loading ? <RefreshCw className="spin" size={16} /> : <Search size={16} />} Розпізнати
            </button>
            <button className="btn btn-ghost" onClick={handleClear} disabled={!text.trim()}>
              <X size={16} /> Очистити
            </button>
          </div>
        </div>

        <div>
          {!previews && !loading && (
            <div className="card" style={{ color: 'var(--text-muted)', textAlign: 'center', padding: '40px 0' }}>
              Тут з'явиться результат парсингу
            </div>
          )}
          {loading && !previews && (
            <div className="card skeleton" style={{ height: 180 }} />
          )}
          {previews && previews.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {previews.map((preview, idx) => {
                const status = preview.validation?.status || 'ok';
                const statusColor = status === 'ok' ? '#4caf50' : status === 'warning' ? '#ff9800' : '#f44336';
                const statusBg = status === 'ok' ? 'rgba(76, 175, 80, 0.1)' : status === 'warning' ? 'rgba(255, 152, 0, 0.1)' : 'rgba(244, 67, 54, 0.1)';

                return (
                  <div key={idx} className="card" style={{ 
                    marginBottom: 0, 
                    borderLeft: `4px solid ${statusColor}`,
                    background: preview.validation?.isWeekend ? 'rgba(255, 235, 59, 0.05)' : 'var(--card-bg)'
                  }}>
                    <div className="card-title" style={{ 
                      display: 'flex', 
                      justifyContent: 'space-between', 
                      alignItems: 'center',
                      marginBottom: 16,
                      paddingBottom: 12,
                      borderBottom: '1px solid var(--border-color)'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ 
                          background: statusColor, 
                          color: 'white', 
                          padding: '2px 8px', 
                          borderRadius: 4, 
                          fontSize: 10,
                          fontWeight: 800,
                          textTransform: 'uppercase'
                        }}>
                          {status === 'ok' ? '✓ OK' : status === 'warning' ? '⚠ УВАГА' : '✖ ПОМИЛКА'}
                        </span>
                        <span style={{ fontSize: 14 }}>{preview.parsed.date}</span>
                      </div>
                      
                      <select 
                        className="select select-sm" 
                        value={classTypes[idx] || ''}
                        onChange={(e) => setClassTypes({ ...classTypes, [idx]: e.target.value })}
                        style={{ 
                          width: 'auto', 
                          minWidth: 140,
                          height: 32,
                          fontSize: 13,
                          background: 'var(--card-bg)',
                          border: `1px solid ${preview.sections?.find((s:any)=>s.name === classTypes[idx])?.isFull ? 'var(--danger)' : 'var(--primary)'}`,
                          color: preview.sections?.find((s:any)=>s.name === classTypes[idx])?.isFull ? 'var(--danger)' : 'var(--primary)',
                          fontWeight: 600,
                          cursor: 'pointer',
                          borderRadius: 6,
                          padding: '0 10px'
                        }}
                      >
                        {preview.sections?.length > 0 ? (
                          preview.sections.map((s: any) => (
                            <option key={s.name} value={s.name} disabled={s.isFull}>
                              {s.name} {s.isFull ? '(ПОВНИЙ!)' : ''}
                            </option>
                          ))
                        ) : (
                          <>
                            <option value="Лекції">Лекції</option>
                            <option value="Практичні">Практичні</option>
                          </>
                        )}
                      </select>
                    </div>

                    {preview.validation?.warnings?.map((w: string, i: number) => (
                      <div key={i} style={{ 
                        color: statusColor, 
                        fontSize: 12, 
                        marginBottom: 12, 
                        display: 'flex', 
                        alignItems: 'center', 
                        gap: 8,
                        background: statusBg,
                        padding: '6px 12px',
                        borderRadius: 6
                      }}>
                        <AlertCircle size={14} /> {w}
                      </div>
                    ))}

                  {preview.sections?.find((s:any)=>s.name === classTypes[idx])?.isFull && (
                    <div style={{ color: 'var(--danger)', fontSize: 11, textAlign: 'right', marginTop: -8, marginBottom: 8 }}>
                      ⚠️ Ця секція вже заповнена!
                    </div>
                  )}

                  <div style={{ marginBottom: 16 }}>
                    <div style={{ display: 'flex', gap: 16, marginBottom: 8 }}>
                      <div style={{ fontSize: 13, opacity: 0.7 }}>Пара: <strong>{preview.parsed.pairNumber}</strong></div>
                      <div style={{ fontSize: 13, opacity: 0.7 }}>Предмет: <strong style={{ color: 'var(--text)' }}>{preview.subject?.fullName || preview.parsed.subjectRaw}</strong></div>
                    </div>
                    {!preview.hasSpreadsheet && !preview.parsed.isUnknown && (
                      <div style={{ marginTop: 8 }}>
                        {/* Warnings already handled above */}
                      </div>
                    )}
                  </div>

                  {preview.parsed.isUnknown ? (
                    <div className="alert alert-info">Повідомлення містить "Хз". Нічого не виставлятимемо.</div>
                  ) : (
                    <table className="preview-table">
                      <thead>
                        <tr>
                          <th>Студент</th>
                          <th>Відмітка</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.marks.absent.map((s: any) => (
                          <tr key={s.surname}>
                            <td>{s.fullName}</td>
                            <td><span className="badge badge-н">Н</span></td>
                          </tr>
                        ))}
                        {preview.marks.late.map((s: any) => (
                          <tr key={s.surname}>
                            <td>{s.fullName}</td>
                            <td><span className="badge badge-з">З</span></td>
                          </tr>
                        ))}
                        {preview.marks.absent.length === 0 && preview.marks.late.length === 0 && (
                          <tr>
                            <td colSpan={2} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Всі присутні</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              )})}

              <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                <button className="btn btn-ghost" onClick={() => setPreviews(null)} disabled={loading}>Скасувати</button>
                <button
                  className="btn btn-success"
                  onClick={handleSubmit}
                  disabled={loading || !hasSendable}
                >
                  <Send size={16} />
                  Відправити все в Google Sheets
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
