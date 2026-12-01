import { useState, useEffect } from 'react';
import api from '../api';
import { RefreshCw } from 'lucide-react';

export default function HistoryPage() {
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchHistory = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/history');
      setHistory(res.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistory();
  }, []);

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h1 className="page-title">Історія записів</h1>
          <p className="page-subtitle">Останні 100 виставлених відміток</p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={fetchHistory} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'spinning' : ''} />
          Оновити
        </button>
      </div>

      <div className="card" style={{ padding: 0 }}>
        <table className="preview-table">
          <thead>
            <tr>
              <th>ID / Дата</th>
              <th>Пара</th>
              <th>Предмет</th>
              <th>Відмітки</th>
              <th>Статус</th>
            </tr>
          </thead>
          <tbody>
            {loading && history.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20 }}>Завантаження...</td></tr>
            ) : history.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20 }}>Історія порожня</td></tr>
            ) : (
              history.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{row.date}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                      {new Date(row.created_at).toLocaleString('uk-UA')}
                    </div>
                  </td>
                  <td>{row.pair_number}</td>
                  <td>{row.subject}</td>
                  <td>
                    {row.marks.map((m: any, i: number) => (
                      <span key={i} className={`badge badge-${m.mark}`} style={{ marginRight: 4 }}>
                        {m.student} ({m.mark.toUpperCase()})
                      </span>
                    ))}
                    {row.marks.length === 0 && <span style={{ color: 'var(--text-muted)' }}>-</span>}
                  </td>
                  <td>
                    <span className="badge" style={{ textTransform: 'capitalize' }}>
                      <span className={`status-dot ${row.status}`} style={{ marginRight: 6 }}></span>
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
