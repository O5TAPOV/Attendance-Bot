import { useState, useEffect } from 'react';
import api from '../api';
import { Save, AlertCircle, Plus, Trash2, DownloadCloud } from 'lucide-react';

export default function SettingsPage() {
  const [subjects, setSubjects] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  // Auto-fetch state
  const [magicUrl, setMagicUrl] = useState('');
  const [magicLoading, setMagicLoading] = useState(false);
  const [magicData, setMagicData] = useState<any>(null);
  
  // Global settings
  const [globalSettings, setGlobalSettings] = useState({
    semesterStart: '2026-02-02',
    lectureOnlyStart: '',
    lectureOnlyEnd: '',
    weekOffset: 0
  });

  // Manual students
  const [newStudentSurname, setNewStudentSurname] = useState('');
  const [newStudentFullName, setNewStudentFullName] = useState('');

  const load = async () => {
    try {
      const [subRes, stuRes, globalRes] = await Promise.all([
        api.get('/api/subjects'),
        api.get('/api/students'),
        api.get('/api/global-settings')
      ]);
      console.log('API Subjects:', subRes.data);
      console.log('API Students:', stuRes.data);
      setSubjects(subRes.data);
      setStudents(stuRes.data);
      setGlobalSettings(globalRes.data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleUpdateSubject = async (id: string, updates: any) => {
    setSaving(id);
    try {
      await api.patch(`/api/subjects/${id}`, updates);
      await load();
    } catch (err: any) {
      const detail = err.response?.data?.error || err.code || err.message;
      alert(`Помилка оновлення: ${detail}`);
    } finally {
      setSaving(null);
    }
  };

  const handleUpdateGlobal = async (updates: any) => {
    const newSettings = { ...globalSettings, ...updates };
    setGlobalSettings(newSettings);
    try {
      await api.post('/api/global-settings', newSettings);
    } catch (err: any) {
      console.error('Failed to save global settings:', err);
    }
  };

  const handleDeleteSubject = async (id: string) => {
    if (!confirm('Видалити предмет?')) return;
    try {
      await api.delete(`/api/subjects/${id}`);
      await load();
    } catch (err: any) { 
      const detail = err.response?.data?.error || err.code || err.message;
      alert(`Помилка видалення: ${detail}`); 
    }
  };

  const handleFetchMagic = async () => {
    if (!magicUrl) return;
    setMagicLoading(true);
    setMagicData(null);
    try {
      const res = await api.post('/api/sheets/info', { url: magicUrl });
      setMagicData(res.data);
    } catch (err: any) {
      const detail = err.response?.data?.error || err.code || err.message;
      alert(`Помилка зчитування таблиці: ${detail}`);
    } finally {
      setMagicLoading(false);
    }
  };

  const handleSaveMagic = async () => {
    if (!magicData) return;
    setSaving('magic');
    try {
      const spreadsheetId = magicUrl.match(/[-\w]{25,}/)?.[0];
      
      // 1. Save subject
      await api.post('/api/subjects', {
        id: `subj_${Date.now()}`,
        fullName: magicData.subjectName,
        aliases: [magicData.suggestedAlias],
        spreadsheetId: spreadsheetId,
        sequencePattern: 'Лекції, ЛЗ, ПЗ'
      });
      
      // 2. Save students
      if (magicData.students && magicData.students.length > 0) {
        await api.post('/api/students/bulk', {
          students: magicData.students
        });
      }

      setMagicUrl('');
      setMagicData(null);
      
      // Give backend a moment and reload
      setTimeout(() => load(), 200);
      
      alert('Предмет та студенти успішно додані!');
    } catch (err: any) {
      const detail = err.response?.data?.error || err.code || err.message;
      alert(`Помилка збереження: ${detail}`);
    } finally {
      setSaving(null);
    }
  };

  const toggleExcludeStudent = async (surname: string, currentStatus: boolean) => {
    try {
      await api.patch(`/api/students/${encodeURIComponent(surname)}`, { 
        isExcluded: !currentStatus 
      });
      await load();
    } catch (err: any) {
      alert('Помилка: ' + err.message);
    }
  };

  const handleAddStudent = async () => {
    if (!newStudentSurname || !newStudentFullName) return alert('Прізвище та ПІБ обов\'язкові');
    try {
      await api.post('/api/students', {
        surname: newStudentSurname,
        fullName: newStudentFullName,
        isExcluded: false
      });
      setNewStudentSurname(''); setNewStudentFullName('');
      await load();
    } catch (err: any) {
      const detail = err.response?.data?.error || err.code || err.message;
      alert(`Помилка додавання студента: ${detail}`);
    }
  };

  const handleDeleteStudent = async (surname: string) => {
    if (!confirm(`Видалити студента ${surname}?`)) return;
    try {
      await api.delete(`/api/students/${encodeURIComponent(surname)}`);
      await load();
    } catch (err: any) { 
      const detail = err.response?.data?.error || err.code || err.message;
      alert(`Помилка видалення студента: ${detail}`); 
    }
  };

  if (loading) return <div>Завантаження...</div>;

  return (
    <div style={{ paddingBottom: 40 }}>
      <h1 className="page-title">Налаштування</h1>
      <p className="page-subtitle">Керування журналами та списками</p>

      <div className="alert alert-warning">
        <AlertCircle size={16} style={{ display: 'inline', marginRight: 8, verticalAlign: 'middle' }} />
        <strong>Наступний семестр:</strong> просто оновіть посилання на нові журнали для існуючих предметів, або додайте нові через авто-пошук.
      </div>

      <div className="card" style={{ marginBottom: 24, border: '1px solid var(--accent)' }}>
        <div className="card-title" style={{ color: 'var(--accent)' }}>🌍 Глобальні налаштування групи</div>
        <div className="grid-3" style={{ gap: 15 }}>
          <div>
            <label className="form-label">Дата початку семестру (Тиждень 1)</label>
            <input 
              type="date" className="input" 
              value={globalSettings.semesterStart}
              onChange={e => handleUpdateGlobal({ semesterStart: e.target.value })}
            />
          </div>
          <div>
            <label className="form-label">Зсув тижня (Week Offset)</label>
            <input 
              type="number" className="input" 
              value={globalSettings.weekOffset || 0}
              onChange={e => handleUpdateGlobal({ weekOffset: parseInt(e.target.value) || 0 })}
            />
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <div className="card" style={{ background: 'var(--bg-dark)', padding: '8px 12px', width: '100%', marginBottom: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--accent)', marginBottom: 2 }}>📊 Статус:</div>
              {(() => {
                const today = new Date();
                const semStart = new Date(globalSettings.semesterStart);
                const diffTime = today.getTime() - semStart.getTime();
                const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
                const weekNum = Math.floor(diffDays / 7) + 1;
                const effective = weekNum + (globalSettings.weekOffset || 0);
                const cycle = ((effective - 1) % 4 + 4) % 4 + 1;
                const isNum = effective % 2 !== 0;
                return (
                  <div style={{ fontSize: 11 }}>
                    Тиждень: <strong>{cycle}</strong> | <strong style={{ color: isNum ? '#4ade80' : '#60a5fa' }}>{isNum ? 'Чисельник' : 'Знаменник'}</strong>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>

        <div className="grid-2" style={{ gap: 15, marginTop: 15 }}>
          <div>
            <label className="form-label">Глобальна начитка (З)</label>
            <input 
              type="date" className="input" 
              value={globalSettings.lectureOnlyStart || ''}
              onChange={e => handleUpdateGlobal({ lectureOnlyStart: e.target.value })}
            />
          </div>
          <div>
            <label className="form-label">Глобальна начитка (ПО)</label>
            <input 
              type="date" className="input" 
              value={globalSettings.lectureOnlyEnd || ''}
              onChange={e => handleUpdateGlobal({ lectureOnlyEnd: e.target.value })}
            />
          </div>
        </div>

        <div style={{ fontSize: 11, opacity: 0.6, marginTop: 10 }}>
          * Від дати початку семестру розраховується Чисельник/Знаменник та номер тижня (1-4). <br/>
          * <strong>Зсув тижня:</strong> додайте 1 або -1, якщо чисельник/знаменник збився. <br/>
          * В період глобальної начитки ВСІ пари всіх предметів будуть вважатися Лекціями.
        </div>
      </div>

      <div className="card">
        <div className="card-title">Журнали предметів (Google Sheets)</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          {subjects.map(s => (
            <div key={s.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ fontWeight: 600 }}>
                  <input
                    type="text" className="input" style={{ width: 400, padding: '4px 8px' }}
                    defaultValue={s.fullName}
                    onBlur={(e) => handleUpdateSubject(s.id, { fullName: e.target.value })}
                  />
                </div>
                <button className="btn btn-ghost btn-sm" style={{ color: 'var(--error)', borderColor: 'transparent' }} onClick={() => handleDeleteSubject(s.id)}>
                  <Trash2 size={14} /> Видалити
                </button>
              </div>
              <div style={{ marginBottom: 12 }}>
                <label style={{ display: 'block', fontSize: 13, marginBottom: 4, opacity: 0.8 }}>План (Черговість пар):</label>
                <input 
                  className="input input-sm"
                  placeholder="Лекції, ЛЗ, Практичні (через кому)"
                  defaultValue={s.sequencePattern || ''}
                  onBlur={(e) => handleUpdateSubject(s.id, { sequencePattern: e.target.value })}
                />
                <div style={{ fontSize: 11, opacity: 0.5, marginTop: 4 }}>
                  Наприклад: Лекції, ЛЗ, ПЗ. Система сама підставить наступну за чергою.
                </div>
              </div>
              <div className="grid-2" style={{ gap: 10, marginTop: 12 }}>
                <div>
                  <label className="form-label">Період начитки (з):</label>
                  <input 
                    type="date" className="input input-sm"
                    defaultValue={s.lectureOnlyStart || ''}
                    onChange={(e) => handleUpdateSubject(s.id, { lectureOnlyStart: e.target.value })}
                  />
                </div>
                <div>
                  <label className="form-label">Період начитки (по):</label>
                  <input 
                    type="date" className="input input-sm"
                    defaultValue={s.lectureOnlyEnd || ''}
                    onChange={(e) => handleUpdateSubject(s.id, { lectureOnlyEnd: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid-2" style={{ gap: 10, alignItems: 'flex-end', marginTop: 12 }}>
                <div>
                  <label className="form-label">Аліаси (через кому)</label>
                  <input
                    type="text" className="input"
                    defaultValue={s.aliases.join(', ')}
                    onBlur={(e) => handleUpdateSubject(s.id, { aliases: e.target.value.split(',').map((x: string)=>x.trim()).filter((x: string)=>x) })}
                  />
                </div>
                <div>
                  <label className="form-label">Посилання на Google Sheet</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      type="text" className="input"
                      defaultValue={s.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${s.spreadsheetId}` : ''}
                      onBlur={(e) => handleUpdateSubject(s.id, { spreadsheetUrl: e.target.value })}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                    />
                    <button className="btn btn-ghost" disabled={saving === s.id}>
                      {saving === s.id ? '...' : <Save size={14} />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}

          {/* AUTO FETCH NEW SUBJECT */}
          <div style={{ background: 'var(--bg)', padding: 16, borderRadius: 8, border: '1px dashed var(--accent)' }}>
            <div style={{ fontWeight: 600, marginBottom: 4, color: 'var(--accent)' }}>✨ Додати предмет автоматично</div>
            <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 12 }}>
              Важливо: Надайте доступ (Share) на email: 
              <code style={{ background: 'rgba(255,255,255,0.1)', padding: '2px 4px', borderRadius: 4, marginLeft: 4, color: '#fff', userSelect: 'all' }}>
                attendance-bot@attendanceofcouples.iam.gserviceaccount.com
              </code>
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <input 
                type="text" className="input" 
                placeholder="Вставте посилання на таблицю Google Sheet..." 
                value={magicUrl} onChange={e => setMagicUrl(e.target.value)} 
              />
              <button className="btn btn-primary" onClick={handleFetchMagic} disabled={!magicUrl || magicLoading} style={{ whiteSpace: 'nowrap' }}>
                <DownloadCloud size={16} /> {magicLoading ? 'Шукаю...' : 'Зчитати дані'}
              </button>
            </div>

            {magicData && (
              <div style={{ marginTop: 16, padding: 12, background: 'var(--bg-card)', borderRadius: 8 }}>
                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">Назва предмету (з таблиці)</label>
                  <input type="text" className="input" value={magicData.subjectName} onChange={e => setMagicData({...magicData, subjectName: e.target.value})} />
                </div>
                <div style={{ marginBottom: 12 }}>
                  <label className="form-label">Пропонований Аліас (можна змінити)</label>
                  <input type="text" className="input" value={magicData.suggestedAlias} onChange={e => setMagicData({...magicData, suggestedAlias: e.target.value})} />
                </div>
                <div style={{ marginBottom: 16 }}>
                  <span style={{ fontSize: 13, color: 'var(--text-dim)' }}>
                    Знайдено студентів: <strong>{magicData.students.length}</strong>. 
                  </span>
                </div>
                <button className="btn btn-success" onClick={handleSaveMagic} disabled={!!saving}>
                   <Save size={16} /> {saving ? 'Зберігаю...' : 'Зберегти предмет та студентів'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>Студенти ({students.length})</span>
          {students.length > 0 && (
            <button className="btn btn-ghost btn-sm" style={{ color: 'var(--error)' }} onClick={async () => {
              if (confirm('Видалити ВСІХ студентів?')) {
                await api.delete('/api/students/all');
                await load();
              }
            }}>
              Очистити список
            </button>
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
          {students.map(s => (
            <div 
              key={s.surname} 
              className="tag" 
              onClick={() => toggleExcludeStudent(s.surname, !!s.isExcluded)}
              style={{ 
                display: 'flex', 
                alignItems: 'center', 
                gap: 6, 
                paddingRight: 4,
                cursor: 'pointer',
                opacity: s.isExcluded ? 0.5 : 1,
                background: s.isExcluded ? 'rgba(255,255,255,0.05)' : undefined,
                transition: 'all 0.2s'
              }}
              title={s.isExcluded ? 'Натисніть, щоб активувати' : 'Натисніть, щоб відрахувати'}
            >
              <span style={{ textDecoration: s.isExcluded ? 'line-through' : 'none' }}>
                {s.fullName}
              </span>
              <button 
                style={{ background: 'none', border: 'none', color: 'var(--error)', cursor: 'pointer', display: 'flex', padding: 2 }}
                onClick={(e) => {
                  e.stopPropagation();
                  handleDeleteStudent(s.surname);
                }}
              ><Trash2 size={12} /></button>
            </div>
          ))}
        </div>

        <div style={{ background: 'var(--bg)', padding: 16, borderRadius: 8, border: '1px dashed var(--border)', display: 'flex', gap: 10, alignItems: 'center' }}>
          <input type="text" className="input" placeholder="Прізвище (напр. Іванов)" value={newStudentSurname} onChange={e => setNewStudentSurname(e.target.value)} />
          <input type="text" className="input" placeholder="ПІБ (Іванов Іван)" value={newStudentFullName} onChange={e => setNewStudentFullName(e.target.value)} />
          <button className="btn btn-primary" style={{ whiteSpace: 'nowrap' }} onClick={handleAddStudent}>
            <Plus size={16} /> Додати
          </button>
        </div>
        {/* Danger Zone */}
        <div style={{ marginTop: '3rem', paddingTop: '2rem', borderTop: '1px solid rgba(255,255,255,0.1)' }}>
          <h3 style={{ color: 'var(--error)', marginBottom: '1rem' }}>Небезпечна зона</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
            Це видалить ВСІ предмети, студентів, плани та історію подачі. Цю дію неможливо скасувати.
          </p>
          <button 
            className="btn btn-ghost" 
            style={{ color: 'var(--error)', borderColor: 'var(--error)' }}
            onClick={async () => {
              if (confirm('ВИДАЛИТИ АБСОЛЮТНО ВСІ ДАНІ? Це очистить базу в нуль.')) {
                try {
                  await api.post('/api/danger/nuke');
                  alert('Базу очищено. Сторінка буде перезавантажена.');
                  window.location.reload();
                } catch (err: any) {
                  alert('Помилка при очищенні: ' + err.message);
                }
              }
            }}
          >
            Скинути все в нуль
          </button>
        </div>
      </div>
    </div>
  );
}
