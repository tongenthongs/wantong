import fs from 'fs';
let code = fs.readFileSync('src/components/admin/AdminPortal.tsx', 'utf8');

// Import deleteChat
code = code.replace(
  "updateOrderStatus, sendMessage, markChatAsRead,",
  "updateOrderStatus, sendMessage, deleteChat, markChatAsRead,"
);

// Add delete button next to each chat
// Let's find: <div className={`text-[9px] font-bold mb-0.5 flex items-center gap-1
// or just find where it renders the chat bubble.
// c.message is rendered like: {c.message && <p className="whitespace-pre-wrap leading-relaxed">{c.message}</p>}

const deleteBtn = `
                            <button 
                              onClick={() => deleteChat(c.id)}
                              className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 bg-red-500/20 text-red-400 rounded-lg hover:bg-red-500 hover:text-white transition-all"
                              title="Hapus Chat"
                            >
                              <Trash2 size={12} />
                            </button>
`;

code = code.replace(
  /className="p-3.5 rounded-2xl max-w-\[85%\] shadow-sm relative group/g,
  'className="p-3.5 rounded-2xl max-w-[85%] shadow-sm relative group'
);

// Wait, let's just insert the delete button after the chat sender name or somewhere inside the bubble
code = code.replace(
  /(\{c\.message && <p className="whitespace-pre-wrap leading-relaxed">\{c\.message\}<\/p>\})/g,
  deleteBtn + '\n                            $1'
);

fs.writeFileSync('src/components/admin/AdminPortal.tsx', code, 'utf8');
console.log('Done AdminPortal');
