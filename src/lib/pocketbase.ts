import { db, auth } from './firebase';
import { collection, doc, getDocs, setDoc, updateDoc, deleteDoc, onSnapshot, query, orderBy, limit, addDoc, getDoc, where } from 'firebase/firestore';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'firebase/auth';

export const POCKETBASE_URL = 'firebase';

class FakeCollection {
  constructor(public name: string) {}

  async authWithPassword(email: string, pass: string) {
    if (this.name !== 'users') throw new Error("Auth only for users");
    let authEmail = email;
    if (!email.includes('@')) {
      authEmail = `${email}@entong.site`;
    }
    const cred = await signInWithEmailAndPassword(auth, authEmail, pass);
    const userDoc = await getDoc(doc(db, 'users', cred.user.uid));
    const model = { id: cred.user.uid, ...userDoc.data() } as any;
    pb.authStore.model = model;
    pb.authStore.token = await cred.user.getIdToken();
    return { token: pb.authStore.token, record: model };
  }

  async getFullList(options: any = {}) {
    let q = query(collection(db, this.name));
    if (options.sort) {
      const isDesc = options.sort.startsWith('-');
      const field = options.sort.replace('-', '');
      q = query(collection(db, this.name), orderBy(field, isDesc ? 'desc' : 'asc'));
    }
    const snap = await getDocs(q);
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  }

  async subscribe(topic: string, callback: (e: any) => void, options: any = {}) {
    const q = query(collection(db, this.name));
    const unsubscribe = onSnapshot(q, (snap) => {
      snap.docChanges().forEach(change => {
        const action = change.type === 'added' ? 'create' : change.type === 'modified' ? 'update' : 'delete';
        callback({
          action,
          record: { id: change.doc.id, ...change.doc.data() }
        });
      });
    });
    return () => unsubscribe();
  }

  async create(data: any) {
    let id = data.id;
    let authUid = null;

    if (this.name === 'users') {
      let email = data.email;
      if (!email || !email.includes('@')) email = `${data.username || 'user'}@entong.site`;
      const cred = await createUserWithEmailAndPassword(auth, email, data.password || data.passwordConfirm || '12345678');
      id = cred.user.uid;
      authUid = id;
    }

    if (!id) {
       const docRef = doc(collection(db, this.name));
       id = docRef.id;
    }
    const docRef = doc(db, this.name, id);
    const { id: _id, password, passwordConfirm, ...saveData } = data; 
    
    // Remove expand if any
    if (saveData.expand) delete saveData.expand;
    if (!saveData.created) saveData.created = new Date().toISOString();
    if (!saveData.updated) saveData.updated = new Date().toISOString();
    
    await setDoc(docRef, saveData);
    return { id, ...saveData };
  }

  async update(id: string, data: any) {
    const docRef = doc(db, this.name, id);
    const { id: _id, expand, ...saveData } = data;
    saveData.updated = new Date().toISOString();
    await updateDoc(docRef, saveData);
    const updated = await getDoc(docRef);
    return { id, ...updated.data() };
  }

  async delete(id: string) {
    await deleteDoc(doc(db, this.name, id));
    return true;
  }

  async getFirstListItem(filter: string) {
    if (filter.startsWith('id="') || filter.startsWith("id='")) {
      const id = filter.match(/id=['"](.*?)['"]/)?.[1];
      if (id) {
        const d = await getDoc(doc(db, this.name, id));
        if (d.exists()) return { id: d.id, ...d.data() };
      }
    }
    throw new Error("getFirstListItem not fully implemented for Firebase adapter");
  }
}

class FakePocketBase {
  baseUrl = 'firebase';
  authStore = {
    model: null as any,
    token: null as string | null,
    clear: () => {
      this.authStore.model = null;
      this.authStore.token = null;
      signOut(auth);
    }
  };
  
  autoCancellation(v: boolean) {}
  
  health = {
    check: async () => true
  }

  collection(name: string) {
    return new FakeCollection(name);
  }
}

export const pb = new FakePocketBase();
