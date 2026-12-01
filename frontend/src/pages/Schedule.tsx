import { useState } from 'react';
import api from '../api';
import { Upload, Calendar, RefreshCw, Save, Plus, X, ArrowLeft } from 'lucide-react';

interface ScheduleEntry {
  day: string;
  pair: number;
  subject: string;
  type: string;
  teacher?: string;
  week?: string;
  date?: string;
}

export default function SchedulePage() {
  const [file, setFile] = useState<File | null>(null);
  const [schedule, setSchedule] = useState<ScheduleEntry[]>([]); // This is the CYCLE (editor)
  const [generatedPlan, setGeneratedPlan] = useState<ScheduleEntry[]>([]); // This is the FINAL PLAN
  const [loading, setLoading] = useState(false);
  const [groupName, setGroupName] = useState('2СОІ');
  
  const [startDate, setStartDate] = useState('2026-02-09');
  const [endDate, setEndDate] = useState('2026-06-30');

  // Persistence logic
  useState(() => {
    const savedSchedule = localStorage.getItem('scheduleDraft');
    const savedStart = localStorage.getItem('startDate');
    const savedEnd = localStorage.getItem('endDate');
    if (savedSchedule) {
      try { setSchedule(JSON.parse(savedSchedule)); } catch(e) {}
    }
    if (savedStart) setStartDate(savedStart);
    if (savedEnd) setEndDate(savedEnd);
  });

  const saveToLocal = (data: ScheduleEntry[]) => {
    localStorage.setItem('scheduleDraft', JSON.stringify(data));
  };

  const handleUpload = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('groupName', groupName);
      const res = await api.post('/api/schedule/upload', formData);
      setSchedule(res.data.schedule);
      saveToLocal(res.data.schedule);
      setGeneratedPlan([]);
    } catch (err: any) {
      alert('Помилка: ' + (err.response?.data?.error || err.message));
    } finally {
      setLoading(false);
    }
  };

  const loadActivePlan = async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/schedule/plan');
      if (res.data.plan && res.data.plan.length > 0) {
        setGeneratedPlan(res.data.plan);
      }
    } catch (err) {
      console.error('Failed to load plan:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleGenerate = async () => {
    setLoading(true);
    try {
      const res = await api.post('/api/schedule/generate', {
        cycle: schedule,
        startDate,
        endDate
      });
      if (res.data.schedule.length === 0) {
          throw new Error('Генератор повернув порожній список. Перевірте дати та розклад.');
      }
      setGeneratedPlan(res.data.schedule);
    } catch (err: any) { 
        alert('Помилка генерації: ' + err.message); 
    }
    finally { setLoading(false); }
  };

  const addWeek = () => {
    const weekNames = Array.from(new Set(schedule.map(s => s.week)));
    const nextNum = weekNames.length + 1;
    const newWeekName = `Тиждень ${nextNum}`;
    // Add first pair for Monday as a starter
    setSchedule([...schedule, { day: 'Понеділок', pair: 1, week: newWeekName, subject: '', type: 'ВІКНО' }]);
  };

  const updateEntry = (item: ScheduleEntry, updates: Partial<ScheduleEntry>) => {
    const newData = schedule.map(s => s === item ? { ...s, ...updates } : s);
    setSchedule(newData);
    saveToLocal(newData);
  };

  const renameWeek = (oldName: string, newName: string) => {
    const newData = schedule.map(s => s.week === oldName ? { ...s, week: newName } : s);
    setSchedule(newData);
    saveToLocal(newData);
  };


  if (loading && schedule.length === 0) return <div className="loading-screen"><RefreshCw className="spin" /> Завантаження...</div>;

  return (
    <div style={{ paddingBottom: 60 }}>
      <h1 className="page-title">Керування розкладом</h1>
      
      {generatedPlan.length === 0 ? (
        <>
          <div className="card" style={{ marginBottom: 24 }}>
            <div className="card-title">1. Завантажити файл або план</div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <input type="text" className="input" style={{ width: 120 }} value={groupName} onChange={e => setGroupName(e.target.value)} placeholder="Група" />
              <input type="file" onChange={e => setFile(e.target.files?.[0] || null)} />
              <button className="btn btn-primary" onClick={handleUpload} disabled={!file || loading}>
                <Upload size={16} /> Розпарсити Excel
              </button>
              <div style={{ borderLeft: '1px solid var(--border)', height: 30, margin: '0 10px' }} />
              <button className="btn btn-ghost" onClick={loadActivePlan} disabled={loading}>
                <RefreshCw size={16} className={loading ? 'spin' : ''} /> Переглянути поточний план із бази
              </button>
            </div>
          </div>

          {schedule.length > 0 && (
            <>
              <div className="card" style={{ marginBottom: 24, border: '1px solid var(--accent)' }}>
                <div className="card-title">2. Період семестру</div>
                <div className="grid-2">
                  <div>
                    <label className="form-label">Початок</label>
                    <input type="date" className="input" value={startDate} onChange={e => setStartDate(e.target.value)} />
                  </div>
                  <div>
                    <label className="form-label">Кінець</label>
                    <input type="date" className="input" value={endDate} onChange={e => setEndDate(e.target.value)} />
                  </div>
                </div>
                <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end' }}>
                    <button className="btn btn-primary" onClick={handleGenerate} disabled={loading}>
                        {loading ? <RefreshCw size={16} className="spin" /> : <Calendar size={16} />} Згенерувати план на семестр
                    </button>
                </div>
              </div>

              <h2 style={{ fontSize: 22, fontWeight: 800, marginBottom: 16 }}>3. Редагування циклу</h2>
              {Array.from(new Set(schedule.map(s => s.week))).sort((a, b) => {
                  if (a === 'Чисельник') return -1;
                  if (b === 'Чисельник') return 1;
                  if (a === 'Знаменник') return -1;
                  if (b === 'Знаменник') return 1;
                  return String(a).localeCompare(String(b));
              }).map(weekName => {
                  const weekLessons = schedule.filter(s => s.week === weekName);
                  return (
                    <div key={weekName as string} className="card" style={{ marginBottom: 40, padding: 24 }}>
                      <div className="week-header" style={{ marginBottom: 24, borderBottom: '2px solid var(--primary)', display: 'inline-block' }}>
                        <input 
                            className="input-inline" 
                            style={{ fontSize: 20, fontWeight: 900, color: 'var(--primary)', minWidth: 200 }}
                            value={weekName as string}
                            onChange={(e) => renameWeek(weekName as string, e.target.value)}
                        />
                      </div>
                      
                      {['Понеділок', 'Вівторок', 'Середа', 'Четвер', "П'ЯТНИЦЯ"].map(dayName => {
                        const dayLessons = weekLessons.filter(l => l.day === dayName);
                        return (
                          <div key={dayName} style={{ marginBottom: 32, marginLeft: 10 }}>
                            <div style={{ fontWeight: 700, marginBottom: 12, opacity: 0.6, fontSize: 13, textTransform: 'uppercase' }}>{dayName}</div>
                            {[1, 2, 3, 4, 5].map(pNum => {
                              const pairItems = dayLessons.filter(l => l.pair === pNum);
                              return (
                                <div key={pNum} style={{ display: 'flex', gap: 12, marginBottom: 10, alignItems: 'flex-start' }}>
                                  <div style={{ width: 24, fontWeight: 900, color: 'var(--primary)', fontSize: 18, marginTop: 6 }}>{pNum}</div>
                                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    {pairItems.map((s, sIdx) => (
                                      <div key={sIdx} style={{ display: 'flex', gap: 12, alignItems: 'center', background: 'var(--bg)', padding: '8px 12px', borderRadius: 12, border: '1px solid var(--border)' }}>
                                        <div style={{ flex: 1 }}>
                                          <input 
                                              className="input-inline" 
                                              value={s.subject} 
                                              onChange={e => updateEntry(s, { subject: e.target.value })}
                                              placeholder="Назва предмету..."
                                          />
                                          <input 
                                              className="input-inline-small" 
                                              value={s.teacher || ''} 
                                              onChange={e => updateEntry(s, { teacher: e.target.value })}
                                              placeholder="Викладач..."
                                          />
                                        </div>
                                        <select 
                                            className="badge-select"
                                            style={{ 
                                                background: s.type === 'ВІКНО' ? 'var(--bg-card)' : 
                                                            s.type.includes('ЛК') ? 'var(--accent)' : 
                                                            s.type.includes('ЛЗ') ? '#8b5cf6' : 'var(--success)'
                                            }}
                                            value={s.type}
                                            onChange={e => updateEntry(s, { type: e.target.value })}
                                        >
                                            <option value="ЛК">ЛК</option>
                                            <option value="ЛЗ">ЛЗ</option>
                                            <option value="ПЗ">ПЗ</option>
                                            <option value="ВІКНО">ВІКНО</option>
                                        </select>
                                        <button className="btn btn-ghost" style={{ padding: 4, border: 'none', color: 'var(--error)' }} onClick={() => setSchedule(schedule.filter(item => item !== s))}>
                                          <X size={16} />
                                        </button>
                                      </div>
                                    ))}
                                    <button 
                                        className="btn btn-ghost btn-sm"
                                        style={{ width: 'fit-content', fontSize: 10, opacity: 0.4, border: 'none', padding: '2px 8px' }}
                                        onClick={() => setSchedule([...schedule, { day: dayName, pair: pNum, week: weekName as string, subject: '', type: 'ПЗ' }])}
                                    >
                                        + Додати предмет на {pNum} пару
                                      </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  );
              })}
              <button className="btn btn-ghost" onClick={addWeek} style={{ width: '100%', padding: 16, border: '1px dashed var(--border)', marginBottom: 40 }}>
                <Plus size={16} /> Додати тиждень у цикл
              </button>
            </>
          )}
        </>
      ) : (
        <div className="final-plan" style={{ maxWidth: 800, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 32, borderBottom: '1px solid var(--border)', paddingBottom: 16 }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
                <button className="btn btn-ghost" onClick={() => setGeneratedPlan([])} style={{ padding: 8 }}>
                    <ArrowLeft size={20} />
                </button>
                <div>
                  <h2 style={{ fontSize: 28, fontWeight: 900 }}>Готовий план</h2>
                  <p style={{ opacity: 0.5 }}>Згенеровано на основі ваших правок</p>
                </div>
            </div>
            <button 
                type="button"
                className="btn btn-success" 
                style={{ padding: '12px 24px', fontSize: 16 }} 
                onClick={async () => {
                    try {
                        console.log('Sending plan to:', api.defaults.baseURL + '/api/schedule/save');
                        const res = await api.post('/api/schedule/save', { plan: generatedPlan });
                        console.log('Save response:', res.data);
                        alert('Збережено в базу даних!');
                    } catch (err: any) { 
                        console.error('SAVE ERROR:', err);
                        alert('Помилка збереження: ' + (err.response?.data?.error || err.message)); 
                    }
                }}
            >
                <Save size={18} /> Зберегти в базу
            </button>
          </div>
          {Object.entries(generatedPlan.reduce((acc: any, item: any) => {
            const key = item.date!;
            if (!acc[key]) acc[key] = [];
            acc[key].push(item);
            return acc;
          }, {})).map(([date, items]: [string, any]) => (
            <div key={date} className="card" style={{ marginBottom: 16, padding: 0, overflow: 'hidden' }}>
                <div style={{ background: 'var(--bg-hover)', padding: '12px 20px', display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid var(--border)' }}>
                    <span style={{ fontWeight: 800, color: 'var(--accent)' }}>{date}</span>
                    <span style={{ fontSize: 12, opacity: 0.5 }}>{items[0].day}</span>
                </div>
                <div style={{ padding: '12px 20px' }}>
                    {items.sort((a: any, b: any) => a.pair - b.pair).map((it: any, idx: number) => (
                        <div key={idx} style={{ display: 'flex', gap: 16, alignItems: 'center', padding: '8px 0' }}>
                            <span style={{ width: 20, fontWeight: 900, color: 'var(--primary)' }}>{it.pair}</span>
                            <div style={{ flex: 1 }}>
                                <div style={{ fontWeight: 600 }}>{it.subject}</div>
                                <div style={{ fontSize: 11, opacity: 0.4 }}>{it.teacher}</div>
                            </div>
                            <span className="badge" style={{ background: it.type.includes('ЛК') ? 'var(--accent-dim)' : 'rgba(52,211,153,0.1)', color: it.type.includes('ЛК') ? 'var(--accent)' : 'var(--success)', border: '1px solid currentColor' }}>{it.type}</span>
                        </div>
                    ))}
                </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
