import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Mic,
  Play,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  ELEVENLABS_PRESET_VOICES,
  OPENAI_PRESET_VOICES,
  STUDIO_CLIP_DEFS,
  clearAiAudioCache,
  deleteStudioClip,
  exportVoicePackJson,
  generateFullKurdishPackWithAi,
  importVoicePackJson,
  listStudioClips,
  playDataUrlAudio,
  saveStudioClip,
} from '../utils/queueVoiceStudio';
import {
  getVoicePrefs,
  setVoicePrefs,
  subscribeVoicePrefs,
  testBilingualAnnouncement,
} from '../utils/queueVoice';

const GROUP_TABS = [
  { id: 'all', label: 'هەموو' },
  { id: 'phrases', label: 'ڕستە بنەڕەتییەکان' },
  { id: 'letters', label: 'پیتەکان' },
  { id: 'ones', label: '١ – ١٩' },
  { id: 'tens', label: '٢٠ – ٩٠' },
  { id: 'hundreds', label: '١٠٠ – ١٠٠٠' },
  { id: 'missing', label: 'تۆمارنەکراوەکان' },
];

export default function QueueVoiceStudioModal({ isOpen, onClose, onShowToast }) {
  const [tab, setTab] = useState('human'); // 'human' | 'ai'
  const [group, setGroup] = useState('all');
  const [clipsMap, setClipsMap] = useState(new Map());
  const [prefs, setPrefsState] = useState(() => getVoicePrefs());
  const [recordingKey, setRecordingKey] = useState(null);
  const [playingKey, setPlayingKey] = useState(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [batchProgress, setBatchProgress] = useState(null);
  const [statusMsg, setStatusMsg] = useState('');
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);

  const notify = (msg, type = 'success') => {
    setStatusMsg(msg);
    if (onShowToast) onShowToast(msg, type);
  };

  const reloadClips = async () => {
    const all = await listStudioClips();
    const m = new Map();
    for (const c of all) m.set(c.key, c);
    setClipsMap(m);
  };

  useEffect(() => {
    if (!isOpen) return;
    void reloadClips();
  }, [isOpen]);

  useEffect(() => subscribeVoicePrefs(setPrefsState), []);

  useEffect(() => {
    return () => {
      try {
        recorderRef.current?.stop();
        streamRef.current?.getTracks().forEach((t) => t.stop());
      } catch {
        /* ignore */
      }
    };
  }, []);

  const recordedCount = useMemo(
    () => STUDIO_CLIP_DEFS.filter((d) => clipsMap.has(d.key)).length,
    [clipsMap]
  );

  const visibleDefs = useMemo(() => {
    if (group === 'all') return STUDIO_CLIP_DEFS;
    if (group === 'missing') return STUDIO_CLIP_DEFS.filter((d) => !clipsMap.has(d.key));
    return STUDIO_CLIP_DEFS.filter((d) => d.group === group);
  }, [group, clipsMap]);

  if (!isOpen) return null;

  async function startRecording(key) {
    if (recordingKey) {
      stopRecording();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setRecordingKey(null);
        if (blob.size > 200) {
          await saveStudioClip(key, blob);
          await reloadClips();
          notify('دەنگەکە تۆمار کرا و بێدەنگییەکەی بڕدرا ✓', 'success');
        }
      };
      recorderRef.current = rec;
      setRecordingKey(key);
      rec.start();
    } catch (err) {
      notify('مایکرۆفۆن بەردەست نییە یان مۆڵەت نەدراوە — دەتوانیت فایلی MP3 ئەپڵۆد بکەیت', 'error');
    }
  }

  function stopRecording() {
    try {
      recorderRef.current?.stop();
    } catch {
      setRecordingKey(null);
    }
  }

  async function handleUploadClip(key, file) {
    if (!file) return;
    await saveStudioClip(key, file);
    await reloadClips();
    notify(`فایلی دەنگی «${key}» پاشەکەوت کرا ✓`, 'success');
  }

  async function handlePlayClip(key) {
    const rec = clipsMap.get(key);
    setPlayingKey(key);
    try {
      if (rec?.dataUrl) {
        await playDataUrlAudio(rec.dataUrl);
      } else {
        const res = await fetch(`/audio/ku/${key}.wav`);
        if (res.ok) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          await new Promise((resolve) => {
            const a = new Audio(url);
            a.onended = resolve;
            a.onerror = resolve;
            a.play().catch(resolve);
          });
          URL.revokeObjectURL(url);
        }
      }
    } finally {
      setPlayingKey(null);
    }
  }

  async function handleBatchGenerateAi() {
    if (!String(prefs.aiApiKey || '').trim()) {
      notify('تکایە سەرەتا API Key ـی ElevenLabs یان OpenAI بنووسە', 'error');
      return;
    }
    setBatchProgress({ current: 0, total: STUDIO_CLIP_DEFS.length - recordedCount, label: '...' });
    try {
      const count = await generateFullKurdishPackWithAi(prefs, (p) => setBatchProgress(p));
      await reloadClips();
      notify(`${count} کلیپی دەنگی کوردی بە AI دروست کران — ئێستا ١٠٠٪ ئۆفلاین کار دەکات!`, 'success');
    } catch (err) {
      notify(err?.message || 'هەڵە لە دروستکردنی دەنگ بە AI', 'error');
    } finally {
      setBatchProgress(null);
    }
  }

  const pct = Math.round((recordedCount / STUDIO_CLIP_DEFS.length) * 100);

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[1200] flex items-center justify-center p-3 sm:p-5 font-kurdish"
      style={{ background: 'rgba(11, 13, 17, 0.78)', backdropFilter: 'blur(10px)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] rounded-2xl overflow-hidden flex flex-col shadow-2xl"
        style={{ background: '#F5F2EB', color: '#0E1014', border: '1px solid #C4A058' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Obsidian Studio Header */}
        <div
          className="px-5 sm:px-6 py-4 flex items-center justify-between gap-3 shrink-0"
          style={{ background: '#0E1014', color: '#FFFFFF', borderBottom: '2px solid #C4A058' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{ background: '#171A21', border: '1px solid #C4A058', color: '#C4A058' }}
            >
              <Mic className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-black">ستۆدیۆی دەنگی کوردی سۆرانی (Voice Studio)</h3>
              <p className="text-[11px] font-semibold" style={{ color: '#C4A058' }}>
                دەنگی مرۆیی ١٠٠٪ کوردی ئۆفلاین + دەنگی زیرەکی AI (ElevenLabs / OpenAI)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer hover:bg-white/10"
            style={{ border: '1px solid rgba(255,255,255,0.14)', color: '#F5F2EB' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs + Engine Priority */}
        <div
          className="px-5 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0"
          style={{ background: '#FFFFFF', borderBottom: '1px solid #E4DFD4' }}
        >
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab('human')}
              className="px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition"
              style={{
                background: tab === 'human' ? '#0E1014' : '#F5F2EB',
                color: tab === 'human' ? '#FFFFFF' : '#4B5563',
                border: tab === 'human' ? '1px solid #C4A058' : '1px solid #DDD7C9',
              }}
            >
              <Mic className="w-3.5 h-3.5" style={{ color: tab === 'human' ? '#C4A058' : undefined }} />
              دەنگی مرۆیی کوردی ({recordedCount}/{STUDIO_CLIP_DEFS.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('ai')}
              className="px-4 py-2 rounded-xl text-xs font-black flex items-center gap-2 cursor-pointer transition"
              style={{
                background: tab === 'ai' ? '#0E1014' : '#F5F2EB',
                color: tab === 'ai' ? '#FFFFFF' : '#4B5563',
                border: tab === 'ai' ? '1px solid #C4A058' : '1px solid #DDD7C9',
              }}
            >
              <Sparkles className="w-3.5 h-3.5" style={{ color: tab === 'ai' ? '#C4A058' : undefined }} />
              دەنگی AI (ElevenLabs / OpenAI)
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="font-bold" style={{ color: '#5A5E66' }}>سەرچاوەی دەنگ:</span>
            <select
              className="px-3 py-1.5 rounded-lg text-xs font-bold outline-none"
              style={{ background: '#F5F2EB', border: '1px solid #DDD7C9', color: '#0E1014' }}
              value={prefs.engine || 'auto'}
              onChange={(e) => setVoicePrefs({ engine: e.target.value })}
            >
              <option value="auto">خۆکار (مرۆیی ← AI ← بڕاوزەر)</option>
              <option value="studio">دەنگی تۆمارکراوی مرۆیی</option>
              <option value="ai">دەنگی زیرەکی AI</option>
              <option value="browser">دەنگی بڕاوزەر</option>
            </select>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {statusMsg && (
            <div
              className="px-4 py-2.5 rounded-xl text-xs font-bold flex items-center justify-between"
              style={{ background: '#FFFFFF', border: '1px solid #C4A058', color: '#0E1014' }}
            >
              <span>{statusMsg}</span>
              <button
                type="button"
                onClick={() => setStatusMsg('')}
                className="text-xs opacity-60 hover:opacity-100 cursor-pointer bg-transparent border-0"
              >
                ✕
              </button>
            </div>
          )}

          {/* TAB 1: HUMAN VOICE PACK RECORDER & UPLOADER */}
          {tab === 'human' && (
            <div className="space-y-4">
              {/* Progress + Export/Import */}
              <div
                className="p-4 rounded-xl space-y-3"
                style={{ background: '#FFFFFF', border: '1px solid #E4DFD4' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-black">
                      ✅ پاکێجی دەنگی کوردی سۆرانی (٤٦ کلیپ) و عەرەبی عێراقی Neural بە خۆکاری ئامادەن! • تۆماری تایبەتی خۆت: {recordedCount}/{STUDIO_CLIP_DEFS.length}
                    </div>
                    <div className="text-[11px] font-semibold mt-0.5" style={{ color: '#646872' }}>
                      دەتوانیت ڕاستەوخۆ کلیک لە «تاقیکردنەوە» بکەیت، یان هەر وشەیەکت ویست بە دەنگی خۆت تۆماری بکەیت تا جێگەی دەنگە بنەڕەتییەکە بگرێتەوە!
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => testBilingualAnnouncement()}
                      className="px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 cursor-pointer"
                      style={{ background: '#C4A058', color: '#0E1014' }}
                    >
                      <Volume2 className="w-3.5 h-3.5" /> تاقیکردنەوە (A-509)
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const n = await exportVoicePackJson();
                        notify(`${n} کلیپی دەنگ وەک فایلی JSON دابەزێنرا`, 'success');
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      style={{ background: '#0E1014', color: '#FFFFFF' }}
                    >
                      <Download className="w-3.5 h-3.5" /> هەناردەی پاکێج
                    </button>
                    <label
                      className="px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      style={{ background: '#F5F2EB', border: '1px solid #DDD7C9', color: '#0E1014' }}
                    >
                      <Upload className="w-3.5 h-3.5" /> هاوردەی پاکێج
                      <input
                        type="file"
                        accept=".json"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const txt = await file.text();
                            const n = await importVoicePackJson(txt);
                            await reloadClips();
                            notify(`${n} کلیپی دەنگی کوردی بە سەرکەوتوویی هاوردە کران ✓`, 'success');
                          } catch {
                            notify('فایلی پاکێج هەڵەیە', 'error');
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="h-2 rounded-full overflow-hidden" style={{ background: '#EAE5DA' }}>
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{ width: `${pct}%`, background: pct === 100 ? '#059669' : '#C4A058' }}
                  />
                </div>

                {/* Group Filters */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {GROUP_TABS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setGroup(g.id)}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition"
                      style={{
                        background: group === g.id ? '#0E1014' : '#F5F2EB',
                        color: group === g.id ? '#FFFFFF' : '#5A5E66',
                        border: '1px solid #DDD7C9',
                      }}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Clips Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {visibleDefs.map((def) => {
                  const hasClip = clipsMap.has(def.key);
                  const isRec = recordingKey === def.key;
                  const isPlaying = playingKey === def.key;

                  return (
                    <div
                      key={def.key}
                      className="p-3.5 rounded-xl flex items-center justify-between gap-2 transition"
                      style={{
                        background: isRec ? '#FEF2F2' : '#FFFFFF',
                        border: isRec
                          ? '1.5px solid #DC2626'
                          : hasClip
                          ? '1px solid #A7F3D0'
                          : '1px solid #E4DFD4',
                      }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {hasClip && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                          <span className="text-sm font-black truncate">{def.label}</span>
                        </div>
                        <div className="text-[11px] font-semibold truncate mt-0.5" style={{ color: '#646872' }}>
                          {def.hint}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => (isRec ? stopRecording() : startRecording(def.key))}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] font-black flex items-center gap-1 cursor-pointer"
                          style={{
                            background: isRec ? '#DC2626' : '#0E1014',
                            color: '#FFFFFF',
                          }}
                          title={isRec ? 'وەستاندنی تۆمارکردن' : 'تۆمارکردن بە مایکرۆفۆن'}
                        >
                          {isRec ? <Square className="w-3 h-3" /> : <Mic className="w-3 h-3" style={{ color: '#C4A058' }} />}
                          <span>{isRec ? 'وەستان' : 'تۆمار'}</span>
                        </button>

                        <label
                          className="p-1.5 rounded-lg cursor-pointer"
                          style={{ background: '#F5F2EB', border: '1px solid #DDD7C9', color: '#0E1014' }}
                          title="ئەپڵۆدی فایلی دەنگی (MP3/WAV)"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <input
                            type="file"
                            accept="audio/*"
                            className="hidden"
                            onChange={(e) => handleUploadClip(def.key, e.target.files?.[0])}
                          />
                        </label>

                        <button
                          type="button"
                          onClick={() => handlePlayClip(def.key)}
                          disabled={isPlaying}
                          className="p-1.5 rounded-lg cursor-pointer"
                          style={{ background: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' }}
                          title="گوێگرتن لە دەنگی کوردی"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>

                        {hasClip && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteStudioClip(def.key);
                              await reloadClips();
                            }}
                            className="p-1.5 rounded-lg cursor-pointer"
                            style={{ background: '#FEF2F2', color: '#DC2626' }}
                            title="سڕینەوەی تۆمارە تایبەتەکەت (گەڕانەوە بۆ دەنگە بنەڕەتییەکە)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: AI NEURAL KURDISH & ARABIC TTS */}
          {tab === 'ai' && (
            <div className="space-y-4">
              <div
                className="p-5 rounded-xl space-y-4"
                style={{ background: '#FFFFFF', border: '1px solid #E4DFD4' }}
              >
                <div>
                  <h4 className="text-sm font-black">دەنگی زیرەکی AIـی ستۆدیۆیی (کوردی سۆرانی + عەرەبی)</h4>
                  <p className="text-xs font-semibold mt-1" style={{ color: '#646872' }}>
                    بە دانانی کلیلی API (ElevenLabs یان OpenAI)، دەنگێکی زۆر سروشتی و ڕوون دەردەچێت و هەموو دەنگەکان لەناو کۆمپیوتەرەکەدا کاش دەکرێن تا دووبارە بێ تێچوو لێبدرێنەوە. کلیلی API تەنها لەسەر ئەم کۆمپیوتەرە هەڵدەگیرێت.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold mb-1">دابینکەری دەنگی AI</label>
                    <select
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none"
                      style={{ background: '#F5F2EB', border: '1px solid #DDD7C9' }}
                      value={prefs.aiProvider || 'elevenlabs'}
                      onChange={(e) => setVoicePrefs({ aiProvider: e.target.value })}
                    >
                      <option value="elevenlabs">ElevenLabs (Multilingual v2 — زۆر نایاب بۆ کوردی)</option>
                      <option value="openai">OpenAI (gpt-4o-mini-tts — کوردی سۆرانی + عەرەبی)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold mb-1">API Key</label>
                    <div className="relative">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        dir="ltr"
                        className="w-full px-3.5 py-2.5 pl-10 rounded-xl text-sm font-mono outline-none"
                        style={{ background: '#F5F2EB', border: '1px solid #DDD7C9' }}
                        placeholder={prefs.aiProvider === 'openai' ? 'sk-...' : 'sk_... / ElevenLabs key'}
                        value={prefs.aiApiKey || ''}
                        onChange={(e) => setVoicePrefs({ aiApiKey: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((v) => !v)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer opacity-60 hover:opacity-100"
                      >
                        {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                {prefs.aiProvider === 'openai' ? (
                  <div>
                    <label className="block text-xs font-bold mb-1">هەڵبژاردنی دەنگی OpenAI</label>
                    <select
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none"
                      style={{ background: '#F5F2EB', border: '1px solid #DDD7C9' }}
                      value={prefs.openaiVoice || 'coral'}
                      onChange={(e) => setVoicePrefs({ openaiVoice: e.target.value })}
                    >
                      {OPENAI_PRESET_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-bold mb-1">دەنگی ئامادەکراوی ElevenLabs</label>
                      <select
                        className="w-full px-3.5 py-2.5 rounded-xl text-sm font-bold outline-none"
                        style={{ background: '#F5F2EB', border: '1px solid #DDD7C9' }}
                        value={
                          ELEVENLABS_PRESET_VOICES.some((v) => v.id === prefs.elevenVoiceId)
                            ? prefs.elevenVoiceId
                            : 'custom'
                        }
                        onChange={(e) => {
                          if (e.target.value !== 'custom') setVoicePrefs({ elevenVoiceId: e.target.value });
                        }}
                      >
                        {ELEVENLABS_PRESET_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name}
                          </option>
                        ))}
                        <option value="custom">دەنگی تایبەتی خۆم (Custom Voice ID)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold mb-1">Voice ID (ئەگەر دەنگی کوردی کلۆنکراوت هەیە)</label>
                      <input
                        dir="ltr"
                        className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono outline-none"
                        style={{ background: '#F5F2EB', border: '1px solid #DDD7C9' }}
                        value={prefs.elevenVoiceId || ''}
                        onChange={(e) => setVoicePrefs({ elevenVoiceId: e.target.value })}
                      />
                    </div>
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.aiForArabic !== false}
                    onChange={(e) => setVoicePrefs({ aiForArabic: e.target.checked })}
                  />
                  دەنگی AI بۆ بەشی عەرەبیش بەکاربهێنە (تا دەنگی کوردی و عەرەبی هەمان دەنگی ستۆدیۆیی بن)
                </label>

                <div className="flex flex-wrap gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => testBilingualAnnouncement()}
                    className="px-4 py-2.5 rounded-xl font-black text-xs flex items-center gap-2 cursor-pointer"
                    style={{ background: '#C4A058', color: '#0E1014' }}
                  >
                    <Volume2 className="w-4 h-4" /> تاقیکردنەوەی دەنگی AI (کوردی + عەرەبی)
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(batchProgress)}
                    onClick={handleBatchGenerateAi}
                    className="px-4 py-2.5 rounded-xl font-black text-xs flex items-center gap-2 cursor-pointer disabled:opacity-50"
                    style={{ background: '#0E1014', color: '#FFFFFF' }}
                  >
                    <Sparkles className="w-4 h-4" style={{ color: '#C4A058' }} />
                    {batchProgress
                      ? `دروستکردن (${batchProgress.current}/${batchProgress.total}): ${batchProgress.label}`
                      : `دروستکردنی هەموو کلیپە ئۆفلاینەکان بە AI (${STUDIO_CLIP_DEFS.length - recordedCount} ماوە)`}
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await clearAiAudioCache();
                      notify('کاشی دەنگی AI پاک کرایەوە', 'info');
                    }}
                    className="px-3.5 py-2.5 rounded-xl font-bold text-xs cursor-pointer"
                    style={{ background: '#F5F2EB', border: '1px solid #DDD7C9', color: '#5A5E66' }}
                  >
                    پاککردنەوەی کاش
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
