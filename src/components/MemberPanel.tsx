import React, { useEffect, useState } from 'react';
import {
  X,
  LogIn,
  LogOut,
  CheckCircle2,
  Clock,
  XCircle,
  ShieldCheck,
  Users,
  Tv,
  Plus,
  Trash2,
  ListPlus,
  Loader2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { signInWithPopup, signInWithRedirect, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import type { Channel } from '../types/tv';
import mobilizleMark from '../assets/images/mobilizle-mark.png';

export interface MemberProfile {
  uid: string;
  firstName: string;
  lastName: string;
  email: string;
  status: 'pending' | 'approved' | 'rejected';
  role: 'member' | 'admin';
}

interface MemberPanelProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  authReady: boolean;
  memberProfile: MemberProfile | null;
  isAdmin: boolean;
  memberChannels: Channel[];
  onSelectChannel: (channel: Channel) => void;
  onOpenImportModal: () => void;
}

const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const STREAM_URL_PATTERN = /^https?:\/\/.+/i;

export const MemberPanel: React.FC<MemberPanelProps> = ({
  open,
  onClose,
  user,
  authReady,
  memberProfile,
  isAdmin,
  memberChannels,
  onSelectChannel,
  onOpenImportModal,
}) => {
  const [activeTab, setActiveTab] = useState<'account' | 'admin'>('account');

  // Registration form
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [formNotice, setFormNotice] = useState<{ type: 'error' | 'success'; text: string } | null>(
    null
  );

  // Admin: members list & exclusive channel creation
  const [allMembers, setAllMembers] = useState<MemberProfile[]>([]);
  const [memberFilter, setMemberFilter] = useState<'all' | 'pending' | 'approved'>('pending');
  const [newChName, setNewChName] = useState('');
  const [newChUrl, setNewChUrl] = useState('');
  const [newChProxy, setNewChProxy] = useState(false);
  const [addingChannel, setAddingChannel] = useState(false);

  // Prefill registration form from Google account
  useEffect(() => {
    if (!user) return;
    if (memberProfile) {
      setFirstName(memberProfile.firstName);
      setLastName(memberProfile.lastName);
      setEmail(memberProfile.email);
      return;
    }
    const parts = (user.displayName || '').trim().split(/\s+/);
    setFirstName((prev) => prev || parts[0] || '');
    setLastName((prev) => prev || parts.slice(1).join(' ') || '');
    setEmail((prev) => prev || user.email || '');
  }, [user, memberProfile]);

  // Close on ESC
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Live members list subscription for Admin only when panel is open
  useEffect(() => {
    if (!open || !authReady || !user || !isAdmin) return;
    const q = query(collection(db, 'members'), orderBy('createdAt', 'desc'), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const rows: MemberProfile[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            uid: String(data.uid || d.id),
            firstName: String(data.firstName || ''),
            lastName: String(data.lastName || ''),
            email: String(data.email || ''),
            status: (data.status as MemberProfile['status']) || 'pending',
            role: (data.role as MemberProfile['role']) || 'member',
          };
        });
        setAllMembers(rows);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'members');
        } catch {
          setFormNotice({
            type: 'error',
            text: 'Üye listesine erişilemedi. Firebase Firestore kurallarının (firestore.rules) yayınlandığından emin olun.',
          });
        }
      }
    );
    return unsubscribe;
  }, [open, authReady, user, isAdmin]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setFormNotice(null);
    setAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-blocked') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch {
          setFormNotice({
            type: 'error',
            text: 'Tarayıcı giriş penceresini engelledi. Lütfen açılır pencerelere izin verip tekrar deneyin.',
          });
        }
      } else if (code === 'auth/unauthorized-domain') {
        setFormNotice({
          type: 'error',
          text: 'Bu alan adı Firebase Authentication yetkili alan adlarında ekli değil.',
        });
      } else if (code === 'auth/operation-not-allowed') {
        setFormNotice({
          type: 'error',
          text: 'Firebase Authentication üzerinde Google ile giriş henüz etkinleştirilmemiş.',
        });
      } else if (code !== 'auth/popup-closed-by-user') {
        const msg = err instanceof Error ? err.message : 'Giriş yapılamadı.';
        setFormNotice({ type: 'error', text: msg });
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setFormNotice(null);
    await signOut(auth);
    setActiveTab('account');
  };

  const handleMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setFormNotice(null);

    const fName = firstName.trim().slice(0, 60);
    const lName = lastName.trim().slice(0, 60);
    const mail = email.trim().slice(0, 160);

    if (!fName || !lName) {
      setFormNotice({ type: 'error', text: 'Lütfen isim ve soyisim alanlarını doldurun.' });
      return;
    }
    if (!EMAIL_PATTERN.test(mail)) {
      setFormNotice({ type: 'error', text: 'Lütfen geçerli bir e-posta adresi girin.' });
      return;
    }

    setSubmitting(true);
    const memberPath = `members/${user.uid}`;
    try {
      if (memberProfile) {
        await updateDoc(doc(db, 'members', user.uid), {
          firstName: fName,
          lastName: lName,
          updatedAt: serverTimestamp(),
        });
        setFormNotice({ type: 'success', text: 'Üyelik bilgileriniz güncellendi.' });
      } else {
        await setDoc(doc(db, 'members', user.uid), {
          uid: user.uid,
          firstName: fName,
          lastName: lName,
          email: mail,
          status: isAdmin ? 'approved' : 'pending',
          role: isAdmin ? 'admin' : 'member',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFormNotice({
          type: 'success',
          text: isAdmin
            ? 'Yönetici profiliniz oluşturuldu.'
            : 'Üyelik başvurunuz alındı. Yönetici onayı sonrası özel yayınlar açılacaktır.',
        });
      }
    } catch (error) {
      try {
        handleFirestoreError(
          error,
          memberProfile ? OperationType.UPDATE : OperationType.CREATE,
          memberPath
        );
      } catch {
        setFormNotice({
          type: 'error',
          text: 'Kayıt kaydedilemedi. Firebase Firestore kurallarının yayınlandığını kontrol edin.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetMemberStatus = async (
    targetUid: string,
    status: 'approved' | 'rejected' | 'pending'
  ) => {
    try {
      await updateDoc(doc(db, 'members', targetUid), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `members/${targetUid}`);
      } catch {
        setFormNotice({ type: 'error', text: 'Üye durumu güncellenemedi (yetki hatası).' });
      }
    }
  };

  const handleDeleteMember = async (targetUid: string) => {
    try {
      await deleteDoc(doc(db, 'members', targetUid));
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, `members/${targetUid}`);
      } catch {
        setFormNotice({ type: 'error', text: 'Üye kaydı silinemedi (yetki hatası).' });
      }
    }
  };

  const handleAddExclusiveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !isAdmin) return;
    setFormNotice(null);

    const name = newChName.trim().slice(0, 80);
    const url = newChUrl.trim().slice(0, 1000);
    if (!name || !STREAM_URL_PATTERN.test(url)) {
      setFormNotice({
        type: 'error',
        text: 'Geçerli bir kanal adı ve http(s):// yayın adresi girin.',
      });
      return;
    }

    const id = `vip_${Date.now()}`;
    const shortCode =
      name
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s.slice(0, 2))
        .join('')
        .toUpperCase()
        .slice(0, 8) || 'VIP';

    setAddingChannel(true);
    try {
      await setDoc(doc(db, 'memberChannels', id), {
        id,
        name,
        shortCode,
        streamUrl: url,
        broadcaster: 'Üye Özel',
        resolution: '1080p',
        preferProxy: newChProxy,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewChName('');
      setNewChUrl('');
      setNewChProxy(false);
      setFormNotice({ type: 'success', text: `${name} onaylı üye kanal listesine eklendi.` });
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.CREATE, `memberChannels/${id}`);
      } catch {
        setFormNotice({ type: 'error', text: 'Özel yayın eklenemedi (Firestore yetki hatası).' });
      }
    } finally {
      setAddingChannel(false);
    }
  };

  const handleDeleteExclusiveChannel = async (channelId: string) => {
    try {
      await deleteDoc(doc(db, 'memberChannels', channelId));
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.DELETE, `memberChannels/${channelId}`);
      } catch {
        setFormNotice({ type: 'error', text: 'Özel yayın silinemedi (Firestore yetki hatası).' });
      }
    }
  };

  const filteredMembers = allMembers.filter((m) => {
    if (memberFilter === 'all') return true;
    return m.status === memberFilter;
  });

  const pendingCount = allMembers.filter((m) => m.status === 'pending').length;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px]"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Üyelik ve yönetim paneli"
        className="fixed top-0 right-0 bottom-0 z-50 w-full sm:w-[420px] bg-[#0E1016] border-l border-white/[0.1] flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="h-14 px-5 border-b border-white/[0.08] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <img
              src={mobilizleMark}
              alt="Mobilizle TV logosu"
              className="w-6 h-6 rounded-md bg-white p-0.5 object-contain shrink-0"
            />
            <span className="font-display text-base font-semibold text-white">Mobilizle</span>
            {isAdmin && (
              <span className="text-[11px] text-emerald-400 font-mono-tabular">· Yönetici</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Paneli kapat"
            className="p-1.5 text-white/60 hover:text-white hover:bg-white/[0.08] rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Admin / Account Switch */}
        {user && isAdmin && (
          <div className="px-5 pt-4 shrink-0">
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#08090C] rounded-lg border border-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('account');
                  setFormNotice(null);
                }}
                className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  activeTab === 'account'
                    ? 'bg-white text-[#08090C]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                Üyeliğim
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('admin');
                  setFormNotice(null);
                }}
                className={`py-1.5 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  activeTab === 'admin'
                    ? 'bg-white text-[#08090C]'
                    : 'text-white/65 hover:text-white'
                }`}
              >
                Onay Paneli {pendingCount > 0 ? `(${pendingCount})` : ''}
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Panel Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {formNotice && (
            <div
              className={`px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed ${
                formNotice.type === 'error'
                  ? 'bg-[#E11D48]/10 border-[#E11D48]/35 text-[#FDA4AF]'
                  : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
              }`}
            >
              {formNotice.text}
            </div>
          )}

          {!authReady ? (
            <div className="py-12 flex items-center justify-center text-xs text-white/50 gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              Oturum kontrol ediliyor...
            </div>
          ) : !user ? (
            /* Signed-Out State */
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#13161E] border border-white/[0.08] space-y-2.5">
                <h3 className="font-display text-sm font-semibold text-white">
                  Üyelik Girişi & Kayıt
                </h3>
                <p className="text-xs text-white/55 leading-relaxed">
                  Google hesabınızla giriş yapıp isim, soyisim ve e-posta bilgilerinizi kaydedin.
                  Üyeliğiniz yönetici panelinden onaylandığında özel yayın kanalları hesabınıza
                  açılır.
                </p>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleGoogleSignIn}
                  className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  {authBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogIn className="w-4 h-4" />
                  )}
                  Google ile Giriş Yap / Üye Ol
                </button>
              </div>
            </div>
          ) : activeTab === 'account' ? (
            /* Signed-In Member Profile & Status */
            <div className="space-y-5">
              {/* Approval Status Banner */}
              {memberProfile && (
                <div className="p-4 rounded-xl bg-[#13161E] border border-white/[0.08]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-white/50">Üyelik Durumu</span>
                    {memberProfile.status === 'approved' || isAdmin ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Onaylandı
                      </span>
                    ) : memberProfile.status === 'rejected' ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FB7185]">
                        <XCircle className="w-3.5 h-3.5" />
                        Reddedildi
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
                        <Clock className="w-3.5 h-3.5" />
                        Onay Bekliyor
                      </span>
                    )}
                  </div>
                  <div className="mt-2 text-sm font-medium text-white">
                    {memberProfile.firstName} {memberProfile.lastName}
                  </div>
                  <div className="text-xs text-white/50 font-mono-tabular mt-0.5">
                    {memberProfile.email}
                  </div>
                </div>
              )}

              {/* Registration / Profile Form */}
              <form
                onSubmit={handleMemberSubmit}
                className="p-4 rounded-xl bg-[#13161E] border border-white/[0.08] space-y-3.5"
              >
                <h3 className="font-display text-sm font-semibold text-white">
                  {memberProfile ? 'Üyelik Bilgileri' : 'Üyelik Başvurusu Tamamla'}
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="member-first-name"
                      className="block text-[11px] text-white/60 mb-1"
                    >
                      İsim
                    </label>
                    <input
                      id="member-first-name"
                      type="text"
                      maxLength={60}
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="Adınız"
                      className="w-full px-3 py-2 text-xs text-white bg-[#08090C] border border-white/[0.12] rounded-lg focus:outline-none focus:border-white/35"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="member-last-name"
                      className="block text-[11px] text-white/60 mb-1"
                    >
                      Soyisim
                    </label>
                    <input
                      id="member-last-name"
                      type="text"
                      maxLength={60}
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="Soyadınız"
                      className="w-full px-3 py-2 text-xs text-white bg-[#08090C] border border-white/[0.12] rounded-lg focus:outline-none focus:border-white/35"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="member-email" className="block text-[11px] text-white/60 mb-1">
                    E-posta
                  </label>
                  <input
                    id="member-email"
                    type="email"
                    maxLength={160}
                    required
                    disabled={Boolean(memberProfile)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ornek@eposta.com"
                    className="w-full px-3 py-2 text-xs font-mono-tabular text-white bg-[#08090C] border border-white/[0.12] rounded-lg disabled:opacity-60 focus:outline-none focus:border-white/35"
                  />
                </div>

                {memberProfile?.status !== 'rejected' && (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    {submitting
                      ? 'Kaydediliyor...'
                      : memberProfile
                        ? 'Bilgileri Güncelle'
                        : 'Üyelik Başvurusu Gönder'}
                  </button>
                )}
              </form>

              {/* Unlocked Member Channels */}
              {(memberProfile?.status === 'approved' || isAdmin) && (
                <div className="p-4 rounded-xl bg-[#13161E] border border-white/[0.08] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      Üyelere Özel Yayınlar
                    </h3>
                    <span className="text-[11px] text-white/45 font-mono-tabular">
                      {memberChannels.length} kanal
                    </span>
                  </div>
                  {memberChannels.length === 0 ? (
                    <p className="text-xs text-white/50">
                      Henüz özel yayın eklenmedi. Yönetici yeni yayın eklediğinde burada ve
                      Kanallar listesinde otomatik görünür.
                    </p>
                  ) : (
                    <div className="divide-y divide-white/[0.06]">
                      {memberChannels.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            onSelectChannel(ch);
                            onClose();
                          }}
                          className="w-full py-2 text-left flex items-center justify-between gap-2 text-xs text-white/85 hover:text-white cursor-pointer"
                        >
                          <span className="truncate font-medium">{ch.name}</span>
                          <span className="text-[11px] text-[#FB7185] shrink-0">İzle</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-2 py-2 text-xs font-medium text-white/70 hover:text-white border border-white/[0.1] hover:border-white/25 rounded-lg transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Çıkış Yap
              </button>
            </div>
          ) : (
            /* Admin Panel Tab: Approve Members & Manage Member-Only Streams */
            <div className="space-y-6">
              {/* Member Approvals */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-white/70" />
                    Üyelik Başvuruları
                  </h3>
                  <div className="flex items-center gap-1 text-[11px]">
                    {(
                      [
                        { id: 'pending', label: 'Bekleyen' },
                        { id: 'approved', label: 'Onaylı' },
                        { id: 'all', label: 'Tümü' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setMemberFilter(f.id)}
                        className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                          memberFilter === f.id
                            ? 'bg-white text-[#08090C] font-medium'
                            : 'text-white/55 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl bg-[#13161E] border border-white/[0.08] divide-y divide-white/[0.06]">
                  {filteredMembers.length === 0 ? (
                    <div className="p-5 text-center text-xs text-white/45">
                      Bu görünümde üyelik kaydı yok.
                    </div>
                  ) : (
                    filteredMembers.map((m) => (
                      <div key={m.uid} className="p-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">
                              {m.firstName} {m.lastName}
                            </div>
                            <div className="text-[11px] text-white/50 font-mono-tabular truncate">
                              {m.email}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-medium shrink-0 ${
                              m.status === 'approved'
                                ? 'text-emerald-400'
                                : m.status === 'rejected'
                                  ? 'text-[#FB7185]'
                                  : 'text-amber-400'
                            }`}
                          >
                            {m.status === 'approved'
                              ? 'Onaylı'
                              : m.status === 'rejected'
                                ? 'Reddedildi'
                                : 'Bekliyor'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          {m.status !== 'approved' && (
                            <button
                              type="button"
                              onClick={() => handleSetMemberStatus(m.uid, 'approved')}
                              className="px-2.5 py-1 text-[11px] font-medium text-white bg-emerald-600 hover:bg-emerald-500 rounded transition-colors cursor-pointer"
                            >
                              Onayla
                            </button>
                          )}
                          {m.status !== 'rejected' && m.role !== 'admin' && (
                            <button
                              type="button"
                              onClick={() => handleSetMemberStatus(m.uid, 'rejected')}
                              className="px-2.5 py-1 text-[11px] font-medium text-white/80 bg-white/[0.08] hover:bg-white/[0.15] rounded transition-colors cursor-pointer"
                            >
                              Reddet
                            </button>
                          )}
                          {m.role !== 'admin' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMember(m.uid)}
                              aria-label="Üyeliği sil"
                              className="ml-auto p-1 text-white/35 hover:text-[#FB7185] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Admin Exclusive Member Channels Manager */}
              <div className="space-y-3 pt-4 border-t border-white/[0.08]">
                <h3 className="font-display text-sm font-semibold text-white flex items-center gap-2">
                  <Tv className="w-4 h-4 text-white/70" />
                  Onaylı Üyelere Özel Yayın Ekle
                </h3>

                <form
                  onSubmit={handleAddExclusiveChannel}
                  className="p-3.5 rounded-xl bg-[#13161E] border border-white/[0.08] space-y-2.5"
                >
                  <input
                    type="text"
                    maxLength={80}
                    required
                    value={newChName}
                    onChange={(e) => setNewChName(e.target.value)}
                    placeholder="Yayın adı (Örn. Spor Özel 1)"
                    className="w-full px-3 py-2 text-xs text-white bg-[#08090C] border border-white/[0.12] rounded-lg focus:outline-none focus:border-white/35"
                  />
                  <input
                    type="url"
                    maxLength={1000}
                    required
                    value={newChUrl}
                    onChange={(e) => setNewChUrl(e.target.value)}
                    placeholder="Yetkili HLS (.m3u8) veya MP4 adresi"
                    className="w-full px-3 py-2 text-xs font-mono-tabular text-white bg-[#08090C] border border-white/[0.12] rounded-lg focus:outline-none focus:border-white/35"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-white/65 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newChProxy}
                      onChange={(e) => setNewChProxy(e.target.checked)}
                      className="accent-[#E11D48]"
                    />
                    Proxy üzerinden oynat
                  </label>
                  <button
                    type="submit"
                    disabled={addingChannel}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-medium text-white bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {addingChannel ? 'Ekleniyor...' : 'Özel Yayın Ekle'}
                  </button>
                </form>

                {memberChannels.length > 0 && (
                  <div className="rounded-xl bg-[#13161E] border border-white/[0.08] divide-y divide-white/[0.06]">
                    {memberChannels.map((ch) => (
                      <div
                        key={ch.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectChannel(ch);
                            onClose();
                          }}
                          className="text-left text-white/85 hover:text-white truncate flex-1 cursor-pointer"
                        >
                          {ch.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExclusiveChannel(ch.id)}
                          aria-label={`${ch.name} yayınını sil`}
                          className="p-1 text-white/40 hover:text-[#FB7185] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Local M3U / Stream Import Tool inside Panel */}
          <div className="pt-4 border-t border-white/[0.08]">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImportModal();
              }}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-medium text-white/80 hover:text-white bg-[#13161E] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg transition-colors cursor-pointer"
            >
              <ListPlus className="w-4 h-4" />
              Kişisel Kanal / M3U Listesi Ekle
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
