import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { useSurvey } from '../context/SurveyContext';
import { api } from '../lib/api';
import { getComplaintsForOwner, saveComplaint } from '../lib/db';
import type { StoredComplaint, StoredComplaintMedia } from '../lib/db';
import {
  COMPLAINT_CATEGORIES,
  MAX_VIDEO_SECONDS,
  MAX_VOICE_SECONDS,
  uploadPendingComplaints,
} from '../lib/complaints';
import type { ComplaintSummary } from '../types';

interface Fix { lat: number; lng: number; accuracy: number }

function pickMime(kind: 'AUDIO' | 'VIDEO'): string | undefined {
  const candidates = kind === 'AUDIO'
    ? ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm']
    : ['video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm'];
  return candidates.find((mime) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime));
}

function Recorder({ kind, onDone }: { kind: 'AUDIO' | 'VIDEO'; onDone: (media: StoredComplaintMedia) => void }) {
  const limit = kind === 'AUDIO' ? MAX_VOICE_SECONDS : MAX_VIDEO_SECONDS;
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const previewRef = useRef<HTMLVideoElement>(null);
  const timerRef = useRef<number>();

  const stop = useCallback(() => recorderRef.current?.state === 'recording' && recorderRef.current.stop(), []);
  useEffect(() => () => { stop(); window.clearInterval(timerRef.current); }, [stop]);

  const start = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia(kind === 'AUDIO'
        ? { audio: true }
        : { audio: true, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      const mimeType = pickMime(kind);
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        ...(kind === 'VIDEO' ? { videoBitsPerSecond: 1_200_000, audioBitsPerSecond: 64_000 } : { audioBitsPerSecond: 48_000 }),
      });
      const chunks: Blob[] = [];
      const startedAt = Date.now();
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = () => {
        window.clearInterval(timerRef.current);
        stream.getTracks().forEach((track) => track.stop());
        if (previewRef.current) previewRef.current.srcObject = null;
        setRecording(false);
        const blob = new Blob(chunks, { type: (recorder.mimeType || mimeType || '').split(';')[0] });
        if (blob.size) {
          onDone({
            kind,
            blob,
            name: kind === 'AUDIO' ? 'Voice note' : 'Video',
            duration_s: Math.min(limit, Math.round((Date.now() - startedAt) / 100) / 10),
          });
        }
      };
      if (kind === 'VIDEO' && previewRef.current) {
        previewRef.current.srcObject = stream;
        void previewRef.current.play();
      }
      recorder.start(1000);
      recorderRef.current = recorder;
      setElapsed(0);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - startedAt) / 1000);
        setElapsed(seconds);
        if (seconds >= limit) recorder.stop();
      }, 250);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recording is not available on this device.');
    }
  };

  return (
    <div style={{ marginTop: 8 }}>
      {kind === 'VIDEO' && recording && (
        <video ref={previewRef} muted playsInline style={{ width: '100%', borderRadius: 8, background: '#000' }} />
      )}
      {kind === 'VIDEO' && !recording && <video ref={previewRef} hidden muted playsInline />}
      <button type="button" className={`btn ${recording ? 'btn-primary' : 'btn-outline'} btn-block`} onClick={recording ? stop : start}>
        {recording
          ? `■ Stop (${elapsed}s / ${limit}s)`
          : kind === 'AUDIO' ? `🎙 Record voice note (max ${limit / 60} min)` : `🎥 Record video (max ${limit}s)`}
      </button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  );
}

export default function ComplaintsPage() {
  const { user } = useAuth();
  const { isOnline } = useSurvey();
  const [districts, setDistricts] = useState<Array<{ id: number; name: string }>>(
    () => user?.districts?.map(({ id, name }) => ({ id, name })) ?? [],
  );
  const [districtId, setDistrictId] = useState('');
  const [category, setCategory] = useState('');
  const [message, setMessage] = useState('');
  const [fix, setFix] = useState<Fix | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [media, setMedia] = useState<StoredComplaintMedia[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [queued, setQueued] = useState<StoredComplaint[]>([]);
  const [submitted, setSubmitted] = useState<ComplaintSummary[]>([]);

  const refreshLists = useCallback(async () => {
    if (!user) return;
    setQueued(await getComplaintsForOwner(user.user_id));
    if (navigator.onLine) {
      try {
        await uploadPendingComplaints(user.user_id);
        setQueued(await getComplaintsForOwner(user.user_id));
        setSubmitted(await api.complaints.mine());
      } catch { /* offline: keep showing the local queue */ }
    }
  }, [user]);

  useEffect(() => { void refreshLists(); }, [refreshLists, isOnline]);

  useEffect(() => {
    if (!isOnline) return;
    api.complaints.districts().then((all) => {
      const assigned = new Set(user?.districts?.map(({ id }) => id) ?? []);
      setDistricts([
        ...all.filter(({ id }) => assigned.has(id)),
        ...all.filter(({ id }) => !assigned.has(id)),
      ]);
    }).catch(() => undefined);
  }, [isOnline, user?.districts]);

  const captureLocation = () => {
    if (!navigator.geolocation) {
      setGpsError('GPS is not available on this device.');
      return;
    }
    setGpsBusy(true);
    setGpsError(navigator.onLine ? '' : 'No internet: the first GPS fix may take up to 2 minutes. Go outdoors.');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setFix({ lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy });
        setGpsError('');
        setGpsBusy(false);
      },
      (err) => {
        setGpsError(err.message || 'Unable to get a GPS fix. Retry outdoors.');
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 120_000, maximumAge: 0 },
    );
  };

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    setMedia((current) => [
      ...current,
      ...Array.from(files).map((file) => ({ kind: 'PHOTO' as const, blob: file, name: file.name, duration_s: null })),
    ].slice(0, 8));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const district = districts.find(({ id }) => String(id) === districtId);
    if (!user || !district || !category || !message.trim() || !fix) {
      setError('District, GPS location, category, and message are required.');
      return;
    }
    setBusy(true);
    try {
      await saveComplaint({
        id: crypto.randomUUID(),
        owner_id: user.user_id,
        district_id: district.id,
        district_name: district.name,
        category,
        message: message.trim(),
        lat: fix.lat,
        lng: fix.lng,
        accuracy_m: Math.round(fix.accuracy * 10) / 10,
        client_created_at: new Date().toISOString(),
        media,
        status: 'pending',
      });
      setCategory('');
      setMessage('');
      setMedia([]);
      setFix(null);
      setNotice(navigator.onLine ? 'Complaint saved. Uploading…' : 'Complaint saved offline. It will upload when you are back online.');
      await refreshLists();
      if (navigator.onLine) setNotice('Complaint saved and queued for upload.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save the complaint.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: 16, display: 'grid', gap: 16 }}>
      <form className="card" onSubmit={submit} style={{ padding: 16, display: 'grid', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Report an issue</h2>

        <label className="form-label" htmlFor="complaint-district">District *</label>
        <select id="complaint-district" className="form-input" value={districtId} onChange={(e) => setDistrictId(e.target.value)} required>
          <option value="">Select district</option>
          {districts.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>

        <label className="form-label">GPS location *</label>
        <button type="button" className="btn btn-outline btn-block" onClick={captureLocation} disabled={gpsBusy}>
          {gpsBusy ? 'Getting GPS fix…' : fix ? '↻ Recapture location' : '📍 Capture location'}
        </button>
        {fix && (
          <div style={{ fontSize: 13 }}>
            {fix.lat.toFixed(6)}, {fix.lng.toFixed(6)} · ±{Math.round(fix.accuracy)} m
          </div>
        )}
        {gpsError && <p className="form-error" role="alert">{gpsError}</p>}

        <label className="form-label" htmlFor="complaint-category">Category *</label>
        <select id="complaint-category" className="form-input" value={category} onChange={(e) => setCategory(e.target.value)} required>
          <option value="">Select category</option>
          {COMPLAINT_CATEGORIES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
        </select>

        <label className="form-label" htmlFor="complaint-message">Message *</label>
        <textarea id="complaint-message" className="form-input" rows={4} maxLength={4000} value={message} onChange={(e) => setMessage(e.target.value)} required />

        <label className="form-label" htmlFor="complaint-photos">Photos (optional)</label>
        <input id="complaint-photos" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" multiple onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
        <Recorder kind="AUDIO" onDone={(item) => setMedia((current) => [...current.filter((m) => m.kind !== 'AUDIO'), item])} />
        <Recorder kind="VIDEO" onDone={(item) => setMedia((current) => [...current.filter((m) => m.kind !== 'VIDEO'), item])} />

        {media.length > 0 && (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {media.map((item, index) => (
              <li key={`${item.kind}-${index}`}>
                {item.kind === 'PHOTO' ? '📷' : item.kind === 'AUDIO' ? '🎙' : '🎥'} {item.name}
                {item.duration_s ? ` (${item.duration_s}s)` : ''} · {(item.blob.size / 1024 / 1024).toFixed(1)} MB{' '}
                <button type="button" className="btn btn-ghost" onClick={() => setMedia((current) => current.filter((_, i) => i !== index))}>Remove</button>
              </li>
            ))}
          </ul>
        )}

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Saving…' : 'Submit complaint'}
        </button>
      </form>

      {queued.length > 0 && (
        <section className="card" style={{ padding: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 16 }}>Waiting to upload ({queued.length})</h3>
          {queued.map((item) => (
            <div key={item.id} style={{ fontSize: 13, padding: '6px 0', borderTop: '1px solid var(--border)' }}>
              <strong>{item.category.replace('_', ' ')}</strong> · {item.district_name}
              {item.status === 'failed' && <div className="form-error">{item.error}</div>}
            </div>
          ))}
        </section>
      )}

      <section className="card" style={{ padding: 16 }}>
        <h3 style={{ marginTop: 0, fontSize: 16 }}>My complaints</h3>
        {submitted.length === 0 && <p style={{ fontSize: 13, margin: 0 }}>No submitted complaints yet.</p>}
        {submitted.map((item) => (
          <div key={item.id} style={{ fontSize: 13, padding: '6px 0', borderTop: '1px solid var(--border)' }}>
            <strong>{item.complaint_code}</strong> · {item.category.replace('_', ' ')} · {item.district_name}
            <span style={{ float: 'right', fontWeight: 600 }}>{item.status.replace('_', ' ')}</span>
            <div style={{ color: 'var(--text-secondary, #666)' }}>{item.message}</div>
          </div>
        ))}
      </section>
    </div>
  );
}
