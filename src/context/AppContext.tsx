import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { UserProfile, GameOrder, ChatMessage, GameItem, QuickReplyTemplate, StaffAttendanceRecord, FinanceRecord, OrderStatus, UserRole } from '../types';
import { pb } from '../lib/pocketbase';
import { INITIAL_USERS, INITIAL_ORDERS, INITIAL_CHATS, INITIAL_GAME_ITEMS, INITIAL_QUICK_REPLIES, INITIAL_ATTENDANCE, INITIAL_FINANCE } from '../lib/mockData';

interface AppContextType {
  currentUser: UserProfile | null;
  setCurrentUser: (user: UserProfile | null) => void;
  users: UserProfile[];
  orders: GameOrder[];
  chats: ChatMessage[];
  items: GameItem[];
  quickReplies: QuickReplyTemplate[];
  attendance: StaffAttendanceRecord[];
  finance: FinanceRecord[];
  isOnlinePB: boolean;
  
  // Anti-Spam Mute System
  mutedUsers: Record<string, number>;
  isUserMuted: (key: string) => boolean;
  getMuteRemainingSeconds: (key: string) => number;
  muteUser: (key: string, minutes?: number) => void;
  unmuteUser: (key: string) => void;

  // Payment & Admin Settings
  adminStatus: 'ONLINE' | 'OFFLINE';
  qrisImageUrl: string;
  danaNumber: string;
  danaName: string;
  storeAvatarUrl: string;
  updatePaymentSettings: (settings: { qrisImageUrl?: string; danaNumber?: string; danaName?: string; adminStatus?: 'ONLINE' | 'OFFLINE'; storeAvatarUrl?: string }) => void;

  // Auth actions
  login: (identity: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  register: (name: string, username: string, phone: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  
  // Order actions
  createOrder: (orderData: Omit<GameOrder, 'id' | 'created' | 'updated'>) => Promise<void>;
  updateOrderStatus: (orderId: string, status: OrderStatus, workerId?: string, workerName?: string) => Promise<void>;
  
  // Chat actions
  sendMessage: (orderId: string, message: string, mediaUrl?: string, mediaType?: 'IMAGE' | 'VIDEO') => Promise<void>;
  deleteChat: (chatId: string) => Promise<void>;
  markChatAsRead: (orderId: string, readerRole?: UserRole) => Promise<void>;
  
  // Item actions
  saveItem: (item: GameItem) => void;
  deleteItem: (id: string) => void;
  
  // Quick reply actions
  saveQuickReply: (qr: QuickReplyTemplate) => void;
  deleteQuickReply: (id: string) => void;

  // User/Customer/Staff actions
  custCounter: number;
  getNextCustCode: () => string;
  saveUser: (user: UserProfile) => void;
  deleteUser: (id: string) => void;

  // Order CRUD
  updateOrder: (order: GameOrder) => void;
  deleteOrder: (id: string) => void;

  // Attendance actions
  checkInStaff: (staffId: string, staffName: string) => void;

  // Finance actions
  addFinanceRecord: (record: Omit<FinanceRecord, 'id'>) => void;

  // Rate limiter & captcha state
  submitCount: number;
  lastSubmitTime: number;
  isRateLimited: boolean;
  captchaQuestion: { num1: number; num2: number; op?: string; answer: number };
  refreshCaptcha: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

const safeGetStorage = <T,>(key: string, fallback: T): T => {
  try {
    const item = localStorage.getItem(key);
    if (!item) return fallback;
    return JSON.parse(item);
  } catch {
    return fallback;
  }
};

const safeSetStorage = (key: string, value: any) => {
  try {
    const stringified = typeof value === 'string' ? value : JSON.stringify(value);
    localStorage.setItem(key, stringified);
  } catch (e) {
    console.warn(`LocalStorage quota exceeded for ${key}, trimming large payloads...`, e);
    try {
      if (key === 'entong_orders' && Array.isArray(value)) {
        const trimmedOrders = value.map((o: any) => ({
          ...o,
          payment_proof: o.payment_proof && o.payment_proof.length > 1000 ? '[BUKTI_TERLAMPIR]' : o.payment_proof
        }));
        localStorage.setItem(key, JSON.stringify(trimmedOrders));
      } else if (key === 'entong_chats' && Array.isArray(value)) {
        const trimmedChats = value.map((c: any) => ({
          ...c,
          attachment: c.attachment && c.attachment.length > 1000 ? '[FILE_TERATTACH]' : c.attachment
        }));
        localStorage.setItem(key, JSON.stringify(trimmedChats));
      } else {
        console.warn(`Failed writing ${key} to storage`, e);
      }
    } catch (e2) {
      console.error(`Failed to save ${key} even after trimming`, e2);
    }
  }
};

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    return safeGetStorage('entong_current_user', null);
  });

  const [users, setUsers] = useState<UserProfile[]>(() => {
    return safeGetStorage('entong_users', INITIAL_USERS);
  });

  const [orders, setOrders] = useState<GameOrder[]>(() => {
    return safeGetStorage('entong_orders', INITIAL_ORDERS);
  });

  const [chats, setChats] = useState<ChatMessage[]>(() => {
    return safeGetStorage('entong_chats', INITIAL_CHATS);
  });

  const [items, setItems] = useState<GameItem[]>(() => {
    return safeGetStorage('entong_items', INITIAL_GAME_ITEMS);
  });

  const [quickReplies, setQuickReplies] = useState<QuickReplyTemplate[]>(() => {
    return safeGetStorage('entong_qrs', INITIAL_QUICK_REPLIES);
  });

  const [attendance, setAttendance] = useState<StaffAttendanceRecord[]>(() => {
    return safeGetStorage('entong_attendance', INITIAL_ATTENDANCE);
  });

  const [finance, setFinance] = useState<FinanceRecord[]>(() => {
    return safeGetStorage('entong_finance', INITIAL_FINANCE);
  });

  const [isOnlinePB, setIsOnlinePB] = useState<boolean>(false);

  // Admin & Payment Settings State
  const [orderCounter, setOrderCounter] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('entong_order_counter');
      return saved ? parseInt(saved, 10) : 20002;
    } catch {
      return 20002;
    }
  });

  const [custCounter, setCustCounter] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('entong_cust_counter');
      return saved ? parseInt(saved, 10) : 3001;
    } catch {
      return 3001;
    }
  });

  const getNextCustCode = (): string => {
    const code = `Cust-${custCounter}`;
    setCustCounter(c => {
      const next = c + 1;
      localStorage.setItem('entong_cust_counter', next.toString());
      return next;
    });
    return code;
  };

  // Anti-Spam Mute System State
  const [mutedUsers, setMutedUsers] = useState<Record<string, number>>(() => {
    return safeGetStorage('entong_muted_users', {});
  });

  useEffect(() => {
    safeSetStorage('entong_muted_users', mutedUsers);
  }, [mutedUsers]);

  const isUserMuted = (key: string): boolean => {
    if (!key) return false;
    const until = mutedUsers[key];
    if (!until) return false;
    if (Date.now() >= until) {
      return false;
    }
    return true;
  };

  const getMuteRemainingSeconds = (key: string): number => {
    if (!key) return 0;
    const until = mutedUsers[key];
    if (!until) return 0;
    const diff = Math.ceil((until - Date.now()) / 1000);
    return diff > 0 ? diff : 0;
  };

  const muteUser = (key: string, minutes: number = 15) => {
    if (!key) return;
    const until = Date.now() + minutes * 60 * 1000;
    setMutedUsers(prev => ({
      ...prev,
      [key]: until
    }));
  };

  const unmuteUser = (key: string) => {
    if (!key) return;
    setMutedUsers(prev => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const [adminStatus, setAdminStatus] = useState<'ONLINE' | 'OFFLINE'>(() => {
    try {
      return (localStorage.getItem('entong_admin_status') as 'ONLINE' | 'OFFLINE') || 'ONLINE';
    } catch {
      return 'ONLINE';
    }
  });

  // Realtime Admin Online Presence Sync
  useEffect(() => {
    const syncAdminPresence = () => {
      const isAdminUser = currentUser?.role === 'ADMIN' || currentUser?.role === 'OWNER';
      if (isAdminUser) {
        const now = Date.now();
        localStorage.setItem('entong_admin_heartbeat', now.toString());
        setAdminStatus('ONLINE');
        localStorage.setItem('entong_admin_status', 'ONLINE');
      } else {
        const lastHeartbeat = parseInt(localStorage.getItem('entong_admin_heartbeat') || '0', 10);
        const isAlive = Date.now() - lastHeartbeat < 15000;
        const currentStatus = isAlive ? 'ONLINE' : 'OFFLINE';
        setAdminStatus(currentStatus);
        localStorage.setItem('entong_admin_status', currentStatus);
      }
    };

    syncAdminPresence();
    const interval = setInterval(syncAdminPresence, 3000);

    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'entong_admin_status' || e.key === 'entong_admin_heartbeat') {
        syncAdminPresence();
      }
    };
    window.addEventListener('storage', handleStorage);

    return () => {
      clearInterval(interval);
      window.removeEventListener('storage', handleStorage);
    };
  }, [currentUser]);
  const [qrisImageUrl, setQrisImageUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('entong_qris_url') || 'https://images.unsplash.com/photo-1628155930542-3c7a64e2c833?auto=format&fit=crop&w=600&q=80';
    } catch {
      return 'https://images.unsplash.com/photo-1628155930542-3c7a64e2c833?auto=format&fit=crop&w=600&q=80';
    }
  });
  const [danaNumber, setDanaNumber] = useState<string>(() => {
    try {
      return localStorage.getItem('entong_dana_num') || '0812-3456-7890';
    } catch {
      return '0812-3456-7890';
    }
  });
  const [danaName, setDanaName] = useState<string>(() => {
    try {
      return localStorage.getItem('entong_dana_name') || 'ENTONG CHAT OFFICIAL';
    } catch {
      return 'ENTONG CHAT OFFICIAL';
    }
  });
  const [storeAvatarUrl, setStoreAvatarUrl] = useState<string>(() => {
    try {
      return localStorage.getItem('entong_store_avatar') || '';
    } catch {
      return '';
    }
  });

  const updatePaymentSettings = (settings: { qrisImageUrl?: string; danaNumber?: string; danaName?: string; adminStatus?: 'ONLINE' | 'OFFLINE'; storeAvatarUrl?: string }) => {
    if (settings.adminStatus !== undefined) {
      setAdminStatus(settings.adminStatus);
      safeSetStorage('entong_admin_status', settings.adminStatus);
    }
    if (settings.qrisImageUrl !== undefined) {
      setQrisImageUrl(settings.qrisImageUrl);
      safeSetStorage('entong_qris_url', settings.qrisImageUrl);
    }
    if (settings.danaNumber !== undefined) {
      setDanaNumber(settings.danaNumber);
      safeSetStorage('entong_dana_num', settings.danaNumber);
    }
    if (settings.danaName !== undefined) {
      setDanaName(settings.danaName);
      safeSetStorage('entong_dana_name', settings.danaName);
    }
    if (settings.storeAvatarUrl !== undefined) {
      setStoreAvatarUrl(settings.storeAvatarUrl);
      safeSetStorage('entong_store_avatar', settings.storeAvatarUrl);
    }
  };

  // Rate Limiter & Captcha
  const [submitCount, setSubmitCount] = useState<number>(0);
  const [lastSubmitTime, setLastSubmitTime] = useState<number>(0);
  const [isRateLimited, setIsRateLimited] = useState<boolean>(false);
  const [captchaQuestion, setCaptchaQuestion] = useState({ num1: 3, num2: 4, op: '+', answer: 7 });

  const refreshCaptcha = () => {
    const ops = ['+', '-', '*'];
    const op = ops[Math.floor(Math.random() * ops.length)];
    let n1 = Math.floor(Math.random() * 15) + 2;
    let n2 = Math.floor(Math.random() * 10) + 1;
    let answer = 7;
    if (op === '+') {
      answer = n1 + n2;
    } else if (op === '-') {
      if (n1 < n2) { const t = n1; n1 = n2; n2 = t; }
      answer = n1 - n2;
    } else {
      n1 = Math.floor(Math.random() * 8) + 1;
      n2 = Math.floor(Math.random() * 5) + 1;
      answer = n1 * n2;
    }
    setCaptchaQuestion({ num1: n1, num2: n2, op, answer });
  };

  // Check rate limit before sensitive actions
  const checkRateLimit = (): boolean => {
    const now = Date.now();
    if (now - lastSubmitTime > 60000) {
      // Reset window after 1 minute
      setSubmitCount(1);
      setLastSubmitTime(now);
      setIsRateLimited(false);
      return true;
    }
    if (submitCount >= 3) {
      setIsRateLimited(true);
      return false;
    }
    setSubmitCount(c => c + 1);
    return true;
  };

  // Save to localStorage whenever state changes
  useEffect(() => {
    if (currentUser) {
      safeSetStorage('entong_current_user', currentUser);
    } else {
      try { localStorage.removeItem('entong_current_user'); } catch {}
    }
  }, [currentUser]);

  useEffect(() => {
    safeSetStorage('entong_users', users);
    safeSetStorage('entong_orders', orders);
    safeSetStorage('entong_chats', chats);
    safeSetStorage('entong_items', items);
    safeSetStorage('entong_qrs', quickReplies);
    safeSetStorage('entong_attendance', attendance);
    safeSetStorage('entong_finance', finance);
  }, [users, orders, chats, items, quickReplies, attendance, finance]);

  // Connect to PocketBase and try fetching / subscribing & periodic polling
  useEffect(() => {
    let unsubscribeOrders: (() => void) | undefined;
    let unsubscribeChats: (() => void) | undefined;
    let unsubscribeItems: (() => void) | undefined;
    let pollInterval: any;

    const initPocketBase = async () => {
      try {
        pb.autoCancellation(false);
        // Test health
        await pb.health.check();
        setIsOnlinePB(true);
        console.log('Connected to PocketBase successfully at', pb.baseUrl);

        const fetchAndSync = async () => {
          try {
            const pbOrders = await pb.collection('orders').getFullList({ sort: '-created' });
            if (pbOrders && pbOrders.length > 0) {
              setOrders(pbOrders.map((o: any) => ({
                id: o.id,
                customer_id: o.customer_id,
                customer_name: o.expand?.customer_id?.name || o.expand?.customer_id?.nama || o.customer_name || o.name || o.nama || 'Customer',
                customer_phone: o.expand?.customer_id?.phone || o.expand?.customer_id?.hp || o.customer_phone || o.phone || o.hp || '',
                game_name: o.game_name,
                package_name: o.package_name,
                price: o.price,
                status: o.status,
                game_username: o.game_username,
                game_password: o.game_password,
                login_method: o.login_method,
                note: o.note,
                worker_id: o.worker_id,
                worker_name: o.worker_name,
                created: o.created,
                updated: o.updated
              })));
            }
          } catch (err) {}

          try {
            const pbChats = await pb.collection('chats').getFullList({ sort: 'created' });
            if (pbChats && pbChats.length > 0) {
              setChats(pbChats.map((c: any) => ({
                id: c.id,
                order_id: c.expand?.order_id?.id || c.order_id || c.chat_id || c.chat || '',
                sender_id: c.sender_id,
                sender_name: c.expand?.sender_id?.name || c.expand?.sender_id?.nama || c.sender_name || c.name || c.nama || 'User',
                sender_role: c.expand?.sender_id?.role || c.sender_role || c.role || 'CUSTOMER',
                message: c.message || c.text || c.pesan || c.content || '',
                media_url: c.media_url,
                media_type: c.media_type,
                is_read: c.is_read,
                created: c.created
              })));
            }
          } catch (err) {}

          try {
            const pbItems = await pb.collection('items').getFullList({ sort: 'created' });
            if (pbItems && pbItems.length > 0) {
              setItems(pbItems.map((i: any) => ({
                id: i.id,
                game_name: i.game_name,
                package_name: i.package_name,
                price: i.price,
                category: i.category,
                image_url: i.image_url,
                stock: i.stock,
                sold_count: i.sold_count,
                description: i.description,
                estimated_time: i.estimated_time || '1-2 Jam'
              })) as GameItem[]);
            }
          } catch (err) {}
        };

        await fetchAndSync();
        pollInterval = setInterval(fetchAndSync, 3000);

        // Try fetching orders from PocketBase if collections exist
        try {
          // Subscribe to realtime
          unsubscribeOrders = await pb.collection('orders').subscribe('*', (e) => {
            const mappedOrder = {
              ...e.record,
              customer_name: e.record.expand?.customer_id?.name || e.record.expand?.customer_id?.nama || e.record.customer_name || e.record.name || e.record.nama || 'Customer',
              customer_phone: e.record.expand?.customer_id?.phone || e.record.expand?.customer_id?.hp || e.record.customer_phone || e.record.phone || e.record.hp || ''
            } as unknown as GameOrder;
            
            if (e.action === 'create') {
              setOrders(prev => {
                if (prev.some(o => o.id === e.record.id)) return prev;
                return [mappedOrder, ...prev];
              });
            } else if (e.action === 'update') {
              setOrders(prev => prev.map(o => o.id === e.record.id ? mappedOrder : o));
            } else if (e.action === 'delete') {
              setOrders(prev => prev.filter(o => o.id !== e.record.id));
            }
          }, { expand: 'customer_id' });
        } catch (err) {
          console.log('PocketBase orders collection sync info:', err);
        }

        try {
          unsubscribeChats = await pb.collection('chats').subscribe('*', (e) => {
            const mappedChat = {
              ...e.record,
              order_id: e.record.expand?.order_id?.id || e.record.order_id || e.record.chat_id || e.record.chat || '',
              sender_name: e.record.expand?.sender_id?.name || e.record.expand?.sender_id?.nama || e.record.sender_name || e.record.name || e.record.nama || 'User',
              sender_role: e.record.expand?.sender_id?.role || e.record.sender_role || e.record.role || 'CUSTOMER',
              message: e.record.message || e.record.text || e.record.pesan || e.record.content || ''
            } as unknown as ChatMessage;

            if (e.action === 'create') {
              setChats(prev => {
                if (prev.some(c => c.id === e.record.id)) return prev;
                return [...prev, mappedChat];
              });
            } else if (e.action === 'update') {
              setChats(prev => prev.map(c => c.id === e.record.id ? mappedChat : c));
            } else if (e.action === 'delete') {
              setChats(prev => prev.filter(c => c.id !== e.record.id));
            }
          }, { expand: 'order_id,sender_id' });
        } catch (err) {
          console.log('PocketBase chats collection sync info:', err);
        }

        try {
          unsubscribeItems = await pb.collection('items').subscribe('*', (e) => {
            const mappedItem = {
              ...e.record,
              game_name: e.record.game_name || '',
              package_name: e.record.package_name || '',
              price: e.record.price || 0,
              estimated_time: e.record.estimated_time || '1-2 Jam'
            } as unknown as GameItem;

            if (e.action === 'create') {
              setItems(prev => {
                if (prev.some(i => i.id === e.record.id)) return prev;
                return [mappedItem, ...prev];
              });
            } else if (e.action === 'update') {
              setItems(prev => prev.map(i => i.id === e.record.id ? mappedItem : i));
            } else if (e.action === 'delete') {
              setItems(prev => prev.filter(i => i.id !== e.record.id));
            }
          });
        } catch (err) {
          console.log('PocketBase items collection sync info:', err);
        }

      } catch (err) {
        setIsOnlinePB(false);
        console.log('Running in local robust storage mode (PocketBase server offline or unreachable).');
      }
    };

    initPocketBase();

    return () => {
      if (pollInterval) clearInterval(pollInterval);
      if (unsubscribeOrders) unsubscribeOrders();
      if (unsubscribeChats) unsubscribeChats();
      if (unsubscribeItems) unsubscribeItems();
    };
  }, []);


  // Auto Cleanup logic
  useEffect(() => {
    if (!isOnlinePB) return;
    if (currentUser?.role !== 'ADMIN' && currentUser?.role !== 'OWNER') return;

    const cleanupRef = setTimeout(async () => {
      try {
        const now = Date.now();
        const threeDaysMs = 3 * 24 * 60 * 60 * 1000;
        const tenDaysMs = 10 * 24 * 60 * 60 * 1000;

        const allChats = await pb.collection('chats').getFullList();
        let deletedCount = 0;
        let mediaClearedCount = 0;

        for (const chat of allChats) {
          const chatTime = new Date(chat.created).getTime();
          const ageMs = now - chatTime;

          if (ageMs > tenDaysMs) {
            await pb.collection('chats').delete(chat.id).catch(() => {});
            deletedCount++;
            continue;
          }

          if (ageMs > threeDaysMs && chat.media_url) {
            await pb.collection('chats').update(chat.id, {
              ...chat,
              media_url: '',
              media_type: ''
            }).catch(() => {});
            mediaClearedCount++;
          }
        }
        if (deletedCount > 0 || mediaClearedCount > 0) {
          console.log(`Auto Cleanup: Deleted ${deletedCount} chats, cleared media from ${mediaClearedCount} chats.`);
        }
      } catch (err) {
        console.error('Auto Cleanup failed:', err);
      }
    }, 10000);

    return () => clearTimeout(cleanupRef);
  }, [isOnlinePB, currentUser]);

  // Auth: Login
  const login = async (identity: string, pass: string): Promise<{ success: boolean; error?: string }> => {
    if (!checkRateLimit()) {
      return { success: false, error: 'Rate limit terlampaui (maks 3x percobaan/menit). Harap tunggu sebentar.' };
    }

    // Special Admin login (entong / kenari88)
    if ((identity === 'entong' || identity === 'admin_entong' || identity === 'sandibayu01@gmail.com') && (pass === 'kenari88' || pass === 'Baummq88')) {
      const adminUser: UserProfile = {
        id: 'u-admin-entong',
        username: 'entong',
        name: 'Admin Entong',
        email: 'admin@entongstore.com',
        phone: '081234567890',
        role: 'ADMIN',
        created: new Date().toISOString()
      };
      setCurrentUser(adminUser);
      return { success: true };
    }

    // Special Owner login (own / kenari88) -> Name automatically "Ceo Entong"
    if (identity === 'own' && pass === 'kenari88') {
      const ownerUser: UserProfile = {
        id: 'u-owner-own',
        username: 'own',
        name: 'Ceo Entong',
        email: 'owner@entongstore.com',
        phone: '081234567890',
        role: 'OWNER',
        created: new Date().toISOString()
      };
      setCurrentUser(ownerUser);
      return { success: true };
    }

    // Check local users list
    const found = users.find(u => u.username === identity || u.email === identity || u.phone === identity);
    if (found) {
      setCurrentUser(found);
      return { success: true };
    }

    // Try PocketBase auth if online
    if (isOnlinePB) {
      try {
        const authData = await pb.collection('users').authWithPassword(identity, pass);
        if (authData && authData.record) {
          const uRecord = authData.record;
          const userObj: UserProfile = {
            id: uRecord.id,
            username: uRecord.username || identity,
            name: uRecord.name || uRecord.username || 'Customer',
            email: uRecord.email || identity,
            phone: uRecord.phone || '',
            role: (uRecord.role as UserRole) || 'CUSTOMER',
            created: uRecord.created
          };
          setCurrentUser(userObj);
          return { success: true };
        }
      } catch (err: any) {
        return { success: false, error: err?.message || 'Username atau password salah di PocketBase.' };
      }
    }

    return { success: false, error: 'Akun tidak ditemukan. Silakan Register terlebih dahulu.' };
  };

  // Auth: Register
  const register = async (name: string, username: string, phone: string, pass: string): Promise<{ success: boolean; error?: string }> => {
    if (!checkRateLimit()) {
      return { success: false, error: 'Rate limit terlampaui. Harap tunggu sebentar.' };
    }

    // Check if username/phone exists locally
    if (users.some(u => u.username === username || u.phone === phone)) {
      return { success: false, error: 'Username atau Nomor WhatsApp sudah terdaftar!' };
    }

    const custCode = getNextCustCode();
    const formattedName = name.startsWith('Cust-') ? name : `${custCode} - ${name}`;

    const newUserData: UserProfile = {
      id: 'u-cust-' + Date.now(),
      username,
      password: pass,
      name: formattedName,
      email: `${username}@entongchat.local`,
      phone,
      role: 'CUSTOMER',
      created: new Date().toISOString()
    };

    // If online PB, try creating in PocketBase
    if (isOnlinePB) {
      try {
        await pb.collection('users').create({
          username,
          name,
          email: `${username}@entongchat.local`,
          phone,
          password: pass,
          passwordConfirm: pass,
          role: 'CUSTOMER'
        });
      } catch (err) {
        console.log('PB register note:', err);
      }
    }

    setUsers(prev => [newUserData, ...prev]);
    setCurrentUser(newUserData);
    return { success: true };
  };

  const logout = () => {
    if (currentUser?.role === 'ADMIN' || currentUser?.role === 'OWNER') {
      localStorage.removeItem('entong_admin_heartbeat');
      localStorage.setItem('entong_admin_status', 'OFFLINE');
      setAdminStatus('OFFLINE');
    }
    setCurrentUser(null);
    if (isOnlinePB) {
      try {
        pb.authStore.clear();
      } catch (e) {}
    }
  };

  // Order actions
  const createOrder = async (orderData: Omit<GameOrder, 'id' | 'created' | 'updated'>) => {
    const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const currentCounter = orderCounter;
    const generatedId = `ETG-${todayStr}-${currentCounter}`;
    
    setOrderCounter(c => {
      const next = c + 1;
      localStorage.setItem('entong_order_counter', next.toString());
      return next;
    });

    const newOrder: GameOrder = {
      ...orderData,
      id: generatedId,
      created: new Date().toISOString(),
      updated: new Date().toISOString()
    };

    if (isOnlinePB) {
      try {
        const { id, ...orderWithoutId } = newOrder;
        await pb.collection('orders').create({
          ...orderWithoutId,
          name: newOrder.customer_name,
          nama: newOrder.customer_name,
          chat_id: newOrder.id,
          chat: newOrder.id
        });
      } catch (err) {
        console.log('PB create order fallback:', err);
      }
    }

    setOrders(prev => [newOrder, ...prev]);

    // Also add initial system greeting chat for this order
    const welcomeChat: ChatMessage = {
      id: 'chat-' + Date.now(),
      order_id: newOrder.id,
      sender_id: 'sys-admin',
      sender_name: 'Admin Entong',
      sender_role: 'ADMIN',
      message: `Halo ${newOrder.customer_name}! Pesanan ${newOrder.game_name} (${newOrder.package_name}) berhasil dibuat. Silakan tunggu sebentar, worker kami akan segera memproses akun Kakak.`,
      is_read: false,
      created: new Date().toISOString()
    };

    if (isOnlinePB) {
      try {
        const { id, ...chatWithoutId } = welcomeChat;
        await pb.collection('chats').create({
          ...chatWithoutId,
          text: welcomeChat.message,
          pesan: welcomeChat.message,
          content: welcomeChat.message
        });
      } catch (e) {}
    }

    setChats(prev => [...prev, welcomeChat]);
  };

  const updateOrderStatus = async (orderId: string, status: OrderStatus, workerId?: string, workerName?: string) => {
    let completedOrderToRecord: GameOrder | null = null;
    setOrders(prev => prev.map(o => {
      if (o.id === orderId) {
        if (status === 'SELESAI' && o.status !== 'SELESAI') {
          completedOrderToRecord = o;
        }
        const updated = {
          ...o,
          status,
          worker_id: workerId !== undefined ? workerId : o.worker_id,
          worker_name: workerName !== undefined ? workerName : o.worker_name,
          updated: new Date().toISOString()
        };
        if (isOnlinePB) {
          pb.collection('orders').update(orderId, updated).catch(() => {});
        }
        return updated;
      }
      return o;
    }));

    if (completedOrderToRecord) {
      const target = completedOrderToRecord as GameOrder;
      addFinanceRecord({
        type: 'INCOME',
        category: `Joki ${target.game_name}`,
        amount: target.price,
        description: `Order #${target.id} (${target.customer_name})`,
        date: new Date().toISOString().split('T')[0],
        created_by: currentUser?.name || 'Sistem Toko'
      });
    }
  };

  // Chat actions
  const sendMessage = async (orderId: string, messageText: string, mediaUrl?: string, mediaType?: 'IMAGE' | 'VIDEO') => {
    if (!currentUser) return;
    const isOwner = currentUser.role === 'OWNER' || currentUser.username === 'own';
    const senderName = isOwner ? 'Ceo Entong' : currentUser.name;
    const senderRole = isOwner ? 'OWNER' : currentUser.role;

    const newMsg: ChatMessage = {
      id: 'msg-' + Date.now(),
      order_id: orderId,
      sender_id: currentUser.id,
      sender_name: senderName,
      sender_role: senderRole,
      message: messageText,
      media_url: mediaUrl,
      media_type: mediaType,
      is_read: false,
      created: new Date().toISOString()
    };

    if (isOnlinePB) {
      try {
        const { id, ...msgWithoutId } = newMsg;
        await pb.collection('chats').create({
          ...msgWithoutId,
          text: newMsg.message,
          pesan: newMsg.message,
          content: newMsg.message
        });
      } catch (err) {
        console.log('PB chat create fallback:', err);
      }
    }

    setChats(prev => [...prev, newMsg]);
  };


  const deleteChat = async (chatId: string) => {
    setChats(prev => prev.filter(c => c.id !== chatId));
    if (isOnlinePB) {
      pb.collection('chats').delete(chatId).catch(console.error);
    }
  };

  const markChatAsRead = async (orderId: string, readerRole?: UserRole) => {
    if (!orderId) return;
    
    const chatsToUpdate: string[] = [];
    
    setChats(prev => {
      const updated = prev.map(c => {
        const isTargetChat = 
          c.order_id === orderId ||
          c.sender_id === orderId ||
          (orderId.startsWith('direct-') && (c.order_id === orderId || c.sender_id === orderId.replace('direct-', '') || c.order_id === orderId.replace('direct-', '')));

        if (isTargetChat && !c.is_read) {
          let shouldMark = false;
          if (!readerRole) {
            shouldMark = true;
          } else if ((readerRole === 'ADMIN' || readerRole === 'WORKER' || readerRole === 'OWNER') && c.sender_role === 'CUSTOMER') {
            shouldMark = true;
          } else if (readerRole === 'CUSTOMER' && c.sender_role !== 'CUSTOMER') {
            shouldMark = true;
          }
          
          if (shouldMark) {
            chatsToUpdate.push(c.id);
            return { ...c, is_read: true };
          }
        }
        return c;
      });
      safeSetStorage('entong_chats', updated);
      return updated;
    });

    if (isOnlinePB && chatsToUpdate.length > 0) {
      chatsToUpdate.forEach(chatId => {
        pb.collection('chats').update(chatId, { is_read: true }).catch(() => {});
      });
    }
  };

  // Item actions
  const saveItem = (item: GameItem) => {
    setItems(prev => {
      const exists = prev.some(i => i.id === item.id);
      if (exists) {
        return prev.map(i => i.id === item.id ? item : i);
      }
      return [item, ...prev];
    });

    if (isOnlinePB) {
      const { id, ...itemWithoutId } = item;
      pb.collection('items').getFirstListItem(`id="${item.id}"`)
        .then(() => pb.collection('items').update(item.id, itemWithoutId).catch(() => {}))
        .catch(() => pb.collection('items').create(itemWithoutId).catch(() => {}));
    }
  };

  const deleteItem = (id: string) => {
    setItems(prev => prev.filter(i => i.id !== id));
    if (isOnlinePB) {
      pb.collection('items').delete(id).catch(() => {});
    }
  };

  // Quick reply actions
  const saveQuickReply = (qr: QuickReplyTemplate) => {
    setQuickReplies(prev => {
      const exists = prev.some(q => q.id === qr.id);
      if (exists) {
        return prev.map(q => q.id === qr.id ? qr : q);
      }
      return [qr, ...prev];
    });
  };

  const deleteQuickReply = (id: string) => {
    setQuickReplies(prev => prev.filter(q => q.id !== id));
  };

  // User/Customer/Staff actions
  const saveUser = (user: UserProfile) => {
    let finalUser = { ...user };
    if (finalUser.role === 'CUSTOMER' && !finalUser.name.startsWith('Cust-')) {
      const custCode = getNextCustCode();
      finalUser.name = `${custCode} - ${finalUser.name}`;
    }
    setUsers(prev => {
      const exists = prev.some(u => u.id === finalUser.id);
      if (exists) {
        return prev.map(u => u.id === finalUser.id ? finalUser : u);
      }
      return [finalUser, ...prev];
    });
  };

  const deleteUser = (id: string) => {
    setUsers(prev => prev.filter(u => u.id !== id));
  };

  // Order CRUD
  const updateOrder = (order: GameOrder) => {
    setOrders(prev => prev.map(o => o.id === order.id ? { ...order, updated: new Date().toISOString() } : o));
    if (isOnlinePB) {
      pb.collection('orders').update(order.id, {
        ...order,
        name: order.customer_name,
        nama: order.customer_name
      }).catch(() => {});
    }
  };

  const deleteOrder = (id: string) => {
    setOrders(prev => prev.filter(o => o.id !== id));
    if (isOnlinePB) {
      pb.collection('orders').delete(id).catch(() => {});
    }
  };

  const checkInStaff = (staffId: string, staffName: string) => {
    const today = new Date().toISOString().split('T')[0];
    const newAtt: StaffAttendanceRecord = {
      id: 'att-' + Date.now(),
      staff_id: staffId,
      staff_name: staffName,
      date: today,
      check_in: new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ' WIB',
      status: 'HADIR',
      notes: 'Hadir tepat waktu'
    };
    setAttendance(prev => [newAtt, ...prev]);
  };

  const addFinanceRecord = (record: Omit<FinanceRecord, 'id'>) => {
    const newFin: FinanceRecord = {
      ...record,
      id: 'fin-' + Date.now()
    };
    setFinance(prev => [newFin, ...prev]);
  };

  return (
    <AppContext.Provider
      value={{
        currentUser,
        setCurrentUser,
        users,
        orders,
        chats,
        items,
        quickReplies,
        attendance,
        finance,
        isOnlinePB,
        mutedUsers,
        isUserMuted,
        getMuteRemainingSeconds,
        muteUser,
        unmuteUser,
        adminStatus,
        qrisImageUrl,
        danaNumber,
        danaName,
        storeAvatarUrl,
        updatePaymentSettings,
        login,
        register,
        logout,
        createOrder,
        updateOrderStatus,
        sendMessage,
        deleteChat,
        markChatAsRead,
        saveItem,
        deleteItem,
        saveQuickReply,
        deleteQuickReply,
        custCounter,
        getNextCustCode,
        saveUser,
        deleteUser,
        updateOrder,
        deleteOrder,
        checkInStaff,
        addFinanceRecord,
        submitCount,
        lastSubmitTime,
        isRateLimited,
        captchaQuestion,
        refreshCaptcha
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return context;
};
