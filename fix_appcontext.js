import fs from 'fs';
let code = fs.readFileSync('src/context/AppContext.tsx', 'utf8');

// 1. Add deleteChat to interface
code = code.replace(
  "sendMessage: (orderId: string, message: string, mediaUrl?: string, mediaType?: 'IMAGE' | 'VIDEO') => Promise<void>;",
  "sendMessage: (orderId: string, message: string, mediaUrl?: string, mediaType?: 'IMAGE' | 'VIDEO') => Promise<void>;\n  deleteChat: (chatId: string) => Promise<void>;"
);

// 2. Add Auto Cleanup logic
const cleanupLogic = `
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
          console.log(\`Auto Cleanup: Deleted \${deletedCount} chats, cleared media from \${mediaClearedCount} chats.\`);
        }
      } catch (err) {
        console.error('Auto Cleanup failed:', err);
      }
    }, 10000);

    return () => clearTimeout(cleanupRef);
  }, [isOnlinePB, currentUser]);
`;

code = code.replace(
  "  // Auth: Login",
  cleanupLogic + "\n  // Auth: Login"
);

// 3. Add deleteChat implementation
const deleteChatImpl = `
  const deleteChat = async (chatId: string) => {
    setChats(prev => prev.filter(c => c.id !== chatId));
    if (isOnlinePB) {
      pb.collection('chats').delete(chatId).catch(console.error);
    }
  };
`;

code = code.replace(
  "  const markChatAsRead = async",
  deleteChatImpl + "\n  const markChatAsRead = async"
);

// 4. Export deleteChat
code = code.replace(
  "        sendMessage,",
  "        sendMessage,\n        deleteChat,"
);

fs.writeFileSync('src/context/AppContext.tsx', code, 'utf8');
console.log('Done AppContext');
