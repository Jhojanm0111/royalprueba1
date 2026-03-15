/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { auth, signInWithGoogle, logout, db } from './firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  onSnapshot, 
  doc, 
  updateDoc, 
  query, 
  where, 
  orderBy,
  Timestamp,
  getDoc,
  getDocFromServer
} from 'firebase/firestore';
import { 
  Car, 
  MapPin, 
  Search, 
  User as UserIcon, 
  LogOut, 
  ChevronRight, 
  Star, 
  Clock, 
  Shield, 
  Navigation,
  Menu,
  X,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Types
interface RideOption {
  id: string;
  name: string;
  description: string;
  price: number;
  icon: React.ReactNode;
  eta: string;
}

const RIDE_OPTIONS: RideOption[] = [
  {
    id: 'luxury_sedan',
    name: 'Luxe Sedan',
    description: 'Sedán de lujo con chofer bilingüe',
    price: 45.50,
    icon: <Car className="w-8 h-8 text-amber-500" />,
    eta: '5 min'
  },
  {
    id: 'suv_premium',
    name: 'SUV Premium',
    description: 'Espacio y confort para 6 personas',
    price: 75.00,
    icon: <Car className="w-8 h-8 text-amber-500" />,
    eta: '8 min'
  },
  {
    id: 'executive_van',
    name: 'Executive Van',
    description: 'Traslados corporativos de alto nivel',
    price: 120.00,
    icon: <Car className="w-8 h-8 text-amber-500" />,
    eta: '12 min'
  }
];

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

const handleFirestoreError = (error: any, operationType: OperationType, path: string | null) => {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  // We don't throw here to avoid crashing the app, but we log it as requested
};

// Error Boundary Component
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, error: any }> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      let errorMessage = "Algo salió mal.";
      try {
        const parsed = JSON.parse(this.state.error.message);
        if (parsed.error && parsed.error.includes("permission-denied")) {
          errorMessage = "Error de permisos en la base de datos. Por favor, contacte al administrador.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen bg-black flex items-center justify-center p-6 text-center">
          <div className="bg-zinc-900 border border-zinc-800 p-8 rounded-3xl max-w-md space-y-4">
            <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
            <h2 className="text-xl font-bold text-white">¡Ups! Algo salió mal</h2>
            <p className="text-zinc-400 text-sm">{errorMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="w-full bg-amber-500 text-black py-3 rounded-xl font-bold hover:bg-amber-400 transition-colors"
            >
              Reintentar
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}

function AppContent() {
  const [user, setUser] = useState<User | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<'home' | 'request' | 'tracking' | 'admin'>('home');
  const [pickup, setPickup] = useState('');
  const [destination, setDestination] = useState('');
  const [selectedRide, setSelectedRide] = useState<RideOption | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [rideDate, setRideDate] = useState(new Date().toISOString().split('T')[0]);
  const [rideTime, setRideTime] = useState(new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false }));

  const [userRole, setUserRole] = useState<'client' | 'driver' | 'admin'>('client');
  const [activeRideId, setActiveRideId] = useState<string | null>(null);
  const [activeRide, setActiveRide] = useState<any>(null);
  const [availableRides, setAvailableRides] = useState<any[]>([]);
  const [allRides, setAllRides] = useState<any[]>([]);
  
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [adminLoginData, setAdminLoginData] = useState({ username: '', password: '' });
  const [adminError, setAdminError] = useState('');
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminTab, setAdminTab] = useState<'rides' | 'drivers'>('rides');
  const [drivers, setDrivers] = useState<any[]>([]);
  const [driverFormData, setDriverFormData] = useState({
    name: '',
    email: '',
    phone: '',
    vehicle: '',
    plate: ''
  });

  // Listen to all rides (for admin)
  useEffect(() => {
    if (!isAdminMode || !user) return;

    const q = query(collection(db, 'rides'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const rides = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setAllRides(rides);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'rides');
    });

    return () => unsubscribe();
  }, [isAdminMode, user]);

  // Listen to all drivers (for admin)
  useEffect(() => {
    if (!isAdminMode || !user) return;

    const q = query(collection(db, 'drivers'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const driversData = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setDrivers(driversData);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'drivers');
    });

    return () => unsubscribe();
  }, [isAdminMode, user]);

  // Generate date options for the next 7 days
  const dateOptions = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() + i);
    return {
      value: d.toISOString().split('T')[0],
      label: i === 0 ? 'Hoy' : d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })
    };
  });

  // Generate time options in 30-minute increments
  const timeOptions = Array.from({ length: 48 }, (_, i) => {
    const hour = Math.floor(i / 2).toString().padStart(2, '0');
    const minute = (i % 2 === 0 ? '00' : '30');
    return `${hour}:${minute}`;
  });

  useEffect(() => {
    const testConnection = async () => {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration. ");
        }
      }
    };
    testConnection();

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        // Fetch user role
        const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
        if (userDoc.exists()) {
          setUserRole(userDoc.data().role || 'client');
        }
      }
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Listen to active ride
  useEffect(() => {
    if (!activeRideId) {
      setActiveRide(null);
      return;
    }

    const unsubscribe = onSnapshot(doc(db, 'rides', activeRideId), (doc) => {
      if (doc.exists()) {
        setActiveRide({ id: doc.id, ...doc.data() });
        if (doc.data().status === 'cancelled') {
          setActiveRideId(null);
          setStep('home');
        }
      }
    }, (error) => {
      handleFirestoreError(error, OperationType.GET, `rides/${activeRideId}`);
    });

    return () => unsubscribe();
  }, [activeRideId]);

  // Listen to available rides (for drivers)
  useEffect(() => {
    if (userRole !== 'driver' || !user) return;

    const q = query(
      collection(db, 'rides'),
      where('status', '==', 'requested'),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const rides = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setAvailableRides(rides);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, 'rides');
    });

    return () => unsubscribe();
  }, [userRole, user]);

  const handleConfirmRide = async () => {
    if (!user || !selectedRide) return;

    try {
      const rideData = {
        passengerId: user.uid,
        passengerName: user.displayName || 'Invitado',
        pickup: { address: pickup },
        destination: { address: destination },
        status: 'requested',
        price: selectedRide.price,
        vehicleType: selectedRide.id,
        vehicleName: selectedRide.name,
        rideDate,
        rideTime,
        createdAt: Timestamp.now()
      };

      const docRef = await addDoc(collection(db, 'rides'), rideData);
      setActiveRideId(docRef.id);
      setStep('tracking');
    } catch (error) {
      console.error("Error creating ride:", error);
    }
  };

  const handleAcceptRide = async (rideId: string) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, 'rides', rideId), {
        status: 'accepted',
        driverId: user.uid,
        driverName: user.displayName || 'Chofer RoyalWay',
        acceptedAt: Timestamp.now()
      });
      setActiveRideId(rideId);
      setStep('tracking');
    } catch (error) {
      console.error("Error accepting ride:", error);
    }
  };

  const handleCancelRide = async () => {
    if (!activeRideId) return;
    try {
      await updateDoc(doc(db, 'rides', activeRideId), {
        status: 'cancelled',
        cancelledAt: Timestamp.now()
      });
      setActiveRideId(null);
      setStep('home');
    } catch (error) {
      console.error("Error cancelling ride:", error);
    }
  };

  const toggleRole = async () => {
    if (!user) return;
    const newRole = userRole === 'client' ? 'driver' : 'client';
    await updateDoc(doc(db, 'users', user.uid), { role: newRole });
    setUserRole(newRole);
    setStep('home');
    setActiveRideId(null);
  };

  const handleGoogleLogin = async () => {
    try {
      await signInWithGoogle();
      setIsGuest(false);
    } catch (error) {
      console.error("Login failed", error);
    }
  };

  const handleGuestMode = () => {
    setIsGuest(true);
  };

  const [logoClicks, setLogoClicks] = useState(0);

  const handleLogoClick = () => {
    const newClicks = logoClicks + 1;
    if (newClicks >= 5) {
      setShowAdminLogin(true);
      setLogoClicks(0);
    } else {
      setLogoClicks(newClicks);
      // Reset clicks after 2 seconds of inactivity
      setTimeout(() => setLogoClicks(0), 2000);
    }
  };

  const handleAdminLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (adminLoginData.username === 'yohan' && adminLoginData.password === 'Asdfgh12345') {
      setIsAdminMode(true);
      setShowAdminLogin(false);
      setAdminError('');
      setStep('admin');
      setIsMenuOpen(false);
    } else {
      setAdminError('Credenciales de administrador incorrectas.');
    }
  };

  const handleAddDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addDoc(collection(db, 'drivers'), {
        ...driverFormData,
        status: 'active',
        createdAt: Timestamp.now()
      });
      setDriverFormData({
        name: '',
        email: '',
        phone: '',
        vehicle: '',
        plate: ''
      });
    } catch (error) {
      console.error("Error adding driver:", error);
    }
  };

  const handleDeleteDriver = async (driverId: string) => {
    try {
      await updateDoc(doc(db, 'drivers', driverId), {
        status: 'inactive'
      });
    } catch (error) {
      console.error("Error deleting driver:", error);
    }
  };

  const handleLogout = async () => {
    await logout();
    setIsGuest(false);
    setIsAdminMode(false);
    setStep('home');
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <motion.div 
          animate={{ scale: [1, 1.1, 1], opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="text-amber-500 text-4xl font-serif italic"
        >
          RoyalWay
        </motion.div>
      </div>
    );
  }

  if (!user && !isGuest) {
    return (
      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-between p-8 relative overflow-hidden">
        {/* Background Gradient */}
        <div className="absolute inset-0 bg-radial-at-t from-zinc-900 to-black opacity-50" />

        {/* Conductores Button (Top Right) */}
        <div className="absolute top-8 right-8 z-20">
          <button 
            onClick={() => {
              // Placeholder for driver login
              alert("Acceso para conductores próximamente");
            }}
            className="flex items-center gap-2 bg-zinc-900/50 border border-zinc-800 px-3 py-1.5 rounded-full hover:border-amber-500/50 transition-all group"
          >
            <UserIcon className="w-3 h-3 text-zinc-500 group-hover:text-amber-500" />
            <span className="text-[9px] uppercase tracking-widest font-bold text-zinc-500 group-hover:text-amber-500">
              Conductores
            </span>
          </button>
        </div>
        
        {/* Logo Section */}
        <motion.div 
          initial={{ y: -50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="z-10 mt-20 text-center"
        >
          <div className="w-24 h-24 bg-amber-500 rounded-full mx-auto mb-6 flex items-center justify-center shadow-[0_0_30px_rgba(245,158,11,0.3)]">
            <Car className="w-12 h-12 text-black" />
          </div>
          <h1 
            onClick={handleLogoClick}
            className="text-5xl font-serif italic tracking-wider text-amber-500 mb-2 cursor-default select-none"
          >
            RoyalWay
          </h1>
          <p className="text-zinc-400 uppercase tracking-[0.3em] text-xs">The Royal Standard of Travel</p>
        </motion.div>

        {/* Login Section */}
        <motion.div 
          initial={{ y: 50, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="z-10 w-full max-w-md space-y-4 mb-12"
        >
          <button 
            onClick={handleGoogleLogin}
            className="w-full bg-white text-black py-4 rounded-full font-semibold flex items-center justify-center gap-3 hover:bg-zinc-200 transition-colors shadow-xl"
          >
            <img src="https://www.google.com/favicon.ico" alt="Google" className="w-5 h-5" />
            Continuar con Google
          </button>
          
          <button 
            onClick={handleGuestMode}
            className="w-full bg-transparent border border-zinc-800 text-zinc-400 py-4 rounded-full font-medium hover:bg-zinc-900 transition-colors"
          >
            Explorar como Invitado
          </button>

          <div className="flex justify-center pt-4">
            <button 
              onClick={() => {
                setAdminLoginData({ username: '', password: '' });
                setAdminError('');
                setShowAdminLogin(true);
              }}
              className="flex items-center gap-2 bg-zinc-900/30 border border-zinc-800/50 px-4 py-2 rounded-full hover:border-amber-500/50 transition-all group"
            >
              <Shield className="w-3 h-3 text-zinc-600 group-hover:text-amber-500" />
              <span className="text-[10px] uppercase tracking-[0.2em] font-bold text-zinc-500 group-hover:text-amber-500">
                Acceso Admin
              </span>
            </button>
          </div>
        </motion.div>

        {/* Footer */}
        <div className="z-10 flex flex-col items-center gap-6 mb-4">
          <div className="text-zinc-600 text-[10px] uppercase tracking-widest">
            © 2026 RoyalWay Luxury Transport
          </div>
        </div>

        {/* Admin Login Modal (Accessible from Login Screen) */}
        <AnimatePresence>
          {showAdminLogin && (
            <>
              <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowAdminLogin(false)}
                className="fixed inset-0 bg-black/90 backdrop-blur-md z-[80]"
              />
              <motion.div 
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.9, opacity: 0 }}
                className="fixed inset-0 flex items-center justify-center p-6 z-[90] pointer-events-none"
              >
                <div className="bg-zinc-950 border border-zinc-800 p-8 rounded-[2.5rem] w-full max-w-md space-y-8 pointer-events-auto shadow-2xl">
                  <div className="text-center space-y-2">
                    <div className="w-16 h-16 bg-amber-500/10 border border-amber-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                      <Shield className="w-8 h-8 text-amber-500" />
                    </div>
                    <h3 className="text-2xl font-serif italic">Acceso Restringido</h3>
                    <p className="text-zinc-500 text-sm">Ingrese sus credenciales de administrador</p>
                  </div>

                  <form onSubmit={handleAdminLogin} className="space-y-4">
                    <div className="space-y-2">
                      <label className="text-[10px] uppercase tracking-widest text-zinc-500 ml-2">Usuario</label>
                      <input 
                        type="text"
                        required
                        value={adminLoginData.username}
                        onChange={(e) => setAdminLoginData(prev => ({ ...prev, username: e.target.value }))}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-6 py-4 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                        placeholder="Nombre de usuario"
                      />
                    </div>
                    <div className="space-y-2">
                      <label className="text-[10px] uppercase tracking-widest text-zinc-500 ml-2">Contraseña</label>
                      <input 
                        type="password"
                        required
                        value={adminLoginData.password}
                        onChange={(e) => setAdminLoginData(prev => ({ ...prev, password: e.target.value }))}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-6 py-4 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                        placeholder="••••••••"
                      />
                    </div>

                    {adminError && (
                      <div className="flex items-center gap-2 text-red-400 text-xs bg-red-400/10 p-3 rounded-xl border border-red-400/20">
                        <AlertCircle className="w-4 h-4" />
                        {adminError}
                      </div>
                    )}

                    <div className="flex gap-3 pt-4">
                      <button 
                        type="button"
                        onClick={() => setShowAdminLogin(false)}
                        className="flex-1 bg-zinc-900 text-zinc-400 py-4 rounded-2xl font-bold hover:bg-zinc-800 transition-colors"
                      >
                        Cancelar
                      </button>
                      <button 
                        type="submit"
                        className="flex-1 bg-amber-500 text-black py-4 rounded-2xl font-bold hover:bg-amber-400 transition-colors"
                      >
                        Ingresar
                      </button>
                    </div>
                  </form>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white font-sans selection:bg-amber-500/30">
      {/* Header */}
      <header className="fixed top-0 left-0 right-0 z-50 bg-black/80 backdrop-blur-md border-b border-zinc-900 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => setIsMenuOpen(true)} className="p-2 hover:bg-zinc-900 rounded-full">
            <Menu className="w-6 h-6 text-amber-500" />
          </button>
          <h1 
            onClick={handleLogoClick}
            className="text-4xl font-serif italic text-amber-500 tracking-tight cursor-default select-none"
          >
            RoyalWay
          </h1>
        </div>
        
        <div className="flex items-center gap-4">
          {isAdminMode && (
            <button 
              onClick={() => {
                setIsAdminMode(false);
                setStep('home');
              }}
              className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/30 px-4 py-2 rounded-full hover:bg-amber-500/20 transition-all group"
            >
              <Shield className="w-4 h-4 text-amber-500" />
              <span className="text-[10px] uppercase tracking-widest font-bold text-amber-500">
                Salir Admin
              </span>
            </button>
          )}
          <div className="hidden md:flex flex-col items-end">
            <span className="text-xs text-zinc-500 uppercase tracking-tighter">Bienvenido</span>
            <span className="text-sm font-medium">{user?.displayName || 'Invitado'}</span>
          </div>
          <div className="w-10 h-10 rounded-full border border-amber-500/30 overflow-hidden bg-zinc-900 flex items-center justify-center">
            {user?.photoURL ? (
              <img src={user.photoURL} alt="Profile" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            ) : (
              <UserIcon className="w-5 h-5 text-amber-500" />
            )}
          </div>
        </div>
      </header>

      {/* Side Menu */}
      <AnimatePresence>
        {isMenuOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsMenuOpen(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[60]"
            />
            <motion.div 
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              className="fixed top-0 left-0 bottom-0 w-80 bg-zinc-950 z-[70] p-8 border-r border-zinc-900"
            >
              <div className="flex justify-between items-center mb-12">
                <span 
                  onClick={handleLogoClick}
                  className="text-2xl font-serif italic text-amber-500 cursor-default select-none"
                >
                  RoyalWay
                </span>
                <button onClick={() => setIsMenuOpen(false)} className="p-2 hover:bg-zinc-900 rounded-full">
                  <X className="w-6 h-6" />
                </button>
              </div>
              
              <nav className="space-y-6">
                <a href="#" className="flex items-center gap-4 text-lg hover:text-amber-500 transition-colors">
                  <Clock className="w-5 h-5" /> Mis Viajes
                </a>
                <a href="#" className="flex items-center gap-4 text-lg hover:text-amber-500 transition-colors">
                  <Shield className="w-5 h-5" /> Seguridad
                </a>
                <a href="#" className="flex items-center gap-4 text-lg hover:text-amber-500 transition-colors">
                  <Star className="w-5 h-5" /> Favoritos
                </a>
                <div className="pt-12 border-t border-zinc-900 space-y-6">
                  {isAdminMode && (
                    <button 
                      onClick={() => {
                        setIsAdminMode(false);
                        setStep('home');
                        setIsMenuOpen(false);
                      }}
                      className="flex items-center gap-4 text-amber-500 hover:text-amber-400 transition-colors w-full"
                    >
                      <Shield className="w-5 h-5" /> Salir de Modo Admin
                    </button>
                  )}
                  <button 
                    onClick={handleLogout}
                    className="flex items-center gap-4 text-zinc-500 hover:text-red-400 transition-colors w-full"
                  >
                    <LogOut className="w-5 h-5" /> Cerrar Sesión
                  </button>
                </div>
              </nav>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Admin Login Modal */}
      <AnimatePresence>
        {showAdminLogin && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAdminLogin(false)}
              className="fixed inset-0 bg-black/90 backdrop-blur-md z-[80]"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="fixed inset-0 flex items-center justify-center p-6 z-[90] pointer-events-none"
            >
              <div className="bg-zinc-950 border border-zinc-800 p-8 rounded-[2.5rem] w-full max-w-md space-y-8 pointer-events-auto shadow-2xl">
                <div className="text-center space-y-2">
                  <div className="w-16 h-16 bg-amber-500/10 border border-amber-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                    <Shield className="w-8 h-8 text-amber-500" />
                  </div>
                  <h3 className="text-2xl font-serif italic">Acceso Restringido</h3>
                  <p className="text-zinc-500 text-sm">Ingrese sus credenciales de administrador</p>
                </div>

                <form onSubmit={handleAdminLogin} className="space-y-4">
                  <div className="space-y-2">
                    <label className="text-[10px] uppercase tracking-widest text-zinc-500 ml-2">Usuario</label>
                    <input 
                      type="text"
                      required
                      value={adminLoginData.username}
                      onChange={(e) => setAdminLoginData(prev => ({ ...prev, username: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-6 py-4 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                      placeholder="Nombre de usuario"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-[10px] uppercase tracking-widest text-zinc-500 ml-2">Contraseña</label>
                    <input 
                      type="password"
                      required
                      value={adminLoginData.password}
                      onChange={(e) => setAdminLoginData(prev => ({ ...prev, password: e.target.value }))}
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-6 py-4 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                      placeholder="••••••••"
                    />
                  </div>

                  {adminError && (
                    <div className="flex items-center gap-2 text-red-400 text-xs bg-red-400/10 p-3 rounded-xl border border-red-400/20">
                      <AlertCircle className="w-4 h-4" />
                      {adminError}
                    </div>
                  )}

                  <div className="flex gap-3 pt-4">
                    <button 
                      type="button"
                      onClick={() => setShowAdminLogin(false)}
                      className="flex-1 bg-zinc-900 text-zinc-400 py-4 rounded-2xl font-bold hover:bg-zinc-800 transition-colors"
                    >
                      Cancelar
                    </button>
                    <button 
                      type="submit"
                      className="flex-1 bg-amber-500 text-black py-4 rounded-2xl font-bold hover:bg-amber-400 transition-colors"
                    >
                      Ingresar
                    </button>
                  </div>
                </form>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Date & Time Picker Modal */}
      <AnimatePresence>
        {isPickerOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsPickerOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60]"
            />
            <motion.div 
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              className="fixed bottom-0 left-0 right-0 bg-zinc-950 border-t border-zinc-900 rounded-t-[3rem] p-8 z-[70] max-h-[85vh] overflow-y-auto"
            >
              <div className="max-w-xl mx-auto space-y-8">
                <div className="flex justify-between items-center">
                  <h3 className="text-2xl font-serif italic">Programar Viaje</h3>
                  <button onClick={() => setIsPickerOpen(false)} className="p-2 bg-zinc-900 rounded-full">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {/* Date Selection */}
                <div className="space-y-4">
                  <p className="text-xs uppercase tracking-widest text-zinc-500 font-bold">Seleccione Fecha</p>
                  <div className="flex gap-3 overflow-x-auto pb-4 no-scrollbar">
                    {dateOptions.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => setRideDate(opt.value)}
                        className={`flex-shrink-0 px-6 py-4 rounded-2xl border transition-all ${
                          rideDate === opt.value 
                            ? 'bg-amber-500 border-amber-500 text-black font-bold' 
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                        }`}
                      >
                        <span className="text-sm">{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Time Selection */}
                <div className="space-y-4">
                  <p className="text-xs uppercase tracking-widest text-zinc-500 font-bold">Seleccione Hora</p>
                  <div className="grid grid-cols-4 gap-3">
                    {timeOptions.map((time) => (
                      <button
                        key={time}
                        onClick={() => setRideTime(time)}
                        className={`py-3 rounded-xl border text-xs transition-all ${
                          rideTime === time 
                            ? 'bg-amber-500 border-amber-500 text-black font-bold' 
                            : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                        }`}
                      >
                        {time}
                      </button>
                    ))}
                  </div>
                </div>

                <button 
                  onClick={() => setIsPickerOpen(false)}
                  className="w-full bg-amber-500 text-black py-5 rounded-2xl font-bold text-lg hover:bg-amber-400 transition-colors shadow-2xl"
                >
                  Confirmar Selección
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <main className="pt-24 pb-12 px-6 max-w-4xl mx-auto space-y-12">
        {step === 'admin' && (
          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-8"
          >
            <div className="flex items-center justify-between">
              <button 
                onClick={() => setStep('home')}
                className="flex items-center gap-2 text-zinc-500 hover:text-amber-500 transition-colors text-xs uppercase tracking-widest font-bold"
              >
                <ChevronRight className="w-4 h-4 rotate-180" />
                Volver al Inicio
              </button>
              <div className="flex gap-2 bg-zinc-950 p-1 rounded-full border border-zinc-800">
                <button 
                  onClick={() => setAdminTab('rides')}
                  className={`px-6 py-2 rounded-full text-[10px] uppercase tracking-widest font-bold transition-all ${adminTab === 'rides' ? 'bg-amber-500 text-black shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                  Viajes
                </button>
                <button 
                  onClick={() => setAdminTab('drivers')}
                  className={`px-6 py-2 rounded-full text-[10px] uppercase tracking-widest font-bold transition-all ${adminTab === 'drivers' ? 'bg-amber-500 text-black shadow-lg' : 'text-zinc-500 hover:text-zinc-300'}`}
                >
                  Conductores
                </button>
              </div>
            </div>

            <div className="space-y-8 bg-zinc-900/20 border border-zinc-800/50 p-8 rounded-[3rem]">
              {!user && (
                <div className="bg-amber-500/10 border border-amber-500/20 p-6 rounded-3xl flex flex-col items-center gap-4 text-center">
                  <Shield className="w-12 h-12 text-amber-500" />
                  <div className="space-y-2">
                    <p className="text-amber-500 font-bold">Sesión de Datos Requerida</p>
                    <p className="text-zinc-500 text-xs">Para visualizar y gestionar los datos de la plataforma, debe iniciar sesión con su cuenta de Google autorizada.</p>
                  </div>
                  <button 
                    onClick={handleGoogleLogin}
                    className="bg-amber-500 text-black px-8 py-3 rounded-full font-bold text-xs uppercase tracking-widest hover:bg-amber-400 transition-all"
                  >
                    Iniciar Sesión con Google
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-5 h-5 text-amber-500" />
                  <h2 className="text-3xl font-serif italic">Dashboard Administrativo</h2>
                </div>
                <p className="text-zinc-500 text-sm">Resumen global de la plataforma RoyalWay.</p>
              </div>

              {adminTab === 'rides' ? (
                <>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-4 text-center">
                      <p className="text-[9px] uppercase tracking-widest text-zinc-500 mb-1">Viajes</p>
                      <p className="text-xl font-bold">{allRides.length}</p>
                    </div>
                    <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-4 text-center">
                      <p className="text-[9px] uppercase tracking-widest text-zinc-500 mb-1">Activos</p>
                      <p className="text-xl font-bold text-emerald-500">{allRides.filter(r => r.status === 'accepted' || r.status === 'requested').length}</p>
                    </div>
                    <div className="bg-zinc-900/50 border border-zinc-800 rounded-2xl p-4 text-center">
                      <p className="text-[9px] uppercase tracking-widest text-zinc-500 mb-1">Cancelados</p>
                      <p className="text-xl font-bold text-red-500">{allRides.filter(r => r.status === 'cancelled').length}</p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h3 className="text-xs uppercase tracking-widest text-zinc-500 font-bold">Actividad Reciente</h3>
                    <div className="max-h-96 overflow-y-auto pr-2 space-y-3 custom-scrollbar">
                      {allRides.length === 0 ? (
                        <div className="p-8 text-center text-zinc-600 border border-dashed border-zinc-800 rounded-3xl">
                          Sin actividad reciente.
                        </div>
                      ) : (
                        allRides.map((ride) => (
                          <div key={ride.id} className="bg-zinc-950/50 border border-zinc-900 rounded-2xl p-4 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-4">
                              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                                ride.status === 'accepted' ? 'bg-emerald-500/10 text-emerald-500' :
                                ride.status === 'cancelled' ? 'bg-red-500/10 text-red-500' :
                                'bg-amber-500/10 text-amber-500'
                              }`}>
                                <Car className="w-4 h-4" />
                              </div>
                              <div>
                                <p className="text-xs font-bold">{ride.passengerName}</p>
                                <p className="text-[9px] text-zinc-500 truncate max-w-[200px]">{ride.destination.address}</p>
                              </div>
                            </div>
                            <div className="text-right">
                              <p className="text-xs font-serif italic text-amber-500">${ride.price?.toFixed(2)}</p>
                              <p className={`text-[8px] uppercase tracking-widest font-bold ${
                                ride.status === 'accepted' ? 'text-emerald-500' :
                                ride.status === 'cancelled' ? 'text-red-500' :
                                'text-zinc-500'
                              }`}>{ride.status}</p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="space-y-8">
                  {/* Add Driver Form */}
                  <div className="bg-zinc-950/50 border border-zinc-800 p-6 rounded-3xl space-y-6">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-amber-500/10 rounded-full flex items-center justify-center">
                        <UserIcon className="w-4 h-4 text-amber-500" />
                      </div>
                      <h3 className="text-xs uppercase tracking-widest text-amber-500 font-bold">Agregar Nuevo Conductor</h3>
                    </div>
                    <form onSubmit={handleAddDriver} className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase tracking-widest text-zinc-600 ml-2">Nombre Completo</label>
                        <input 
                          type="text" 
                          placeholder="Ej. Juan Pérez" 
                          required
                          value={driverFormData.name}
                          onChange={(e) => setDriverFormData({...driverFormData, name: e.target.value})}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase tracking-widest text-zinc-600 ml-2">Correo Electrónico</label>
                        <input 
                          type="email" 
                          placeholder="juan@royalway.com" 
                          required
                          value={driverFormData.email}
                          onChange={(e) => setDriverFormData({...driverFormData, email: e.target.value})}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase tracking-widest text-zinc-600 ml-2">Teléfono</label>
                        <input 
                          type="tel" 
                          placeholder="+1 234 567 890" 
                          required
                          value={driverFormData.phone}
                          onChange={(e) => setDriverFormData({...driverFormData, phone: e.target.value})}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase tracking-widest text-zinc-600 ml-2">Vehículo</label>
                        <input 
                          type="text" 
                          placeholder="Ej. Mercedes-Benz S-Class" 
                          required
                          value={driverFormData.vehicle}
                          onChange={(e) => setDriverFormData({...driverFormData, vehicle: e.target.value})}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] uppercase tracking-widest text-zinc-600 ml-2">Placa</label>
                        <input 
                          type="text" 
                          placeholder="ABC-1234" 
                          required
                          value={driverFormData.plate}
                          onChange={(e) => setDriverFormData({...driverFormData, plate: e.target.value})}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-amber-500 transition-colors"
                        />
                      </div>
                      <div className="flex items-end">
                        <button 
                          type="submit"
                          className="w-full bg-amber-500 text-black font-bold h-[46px] rounded-xl hover:bg-amber-400 transition-all shadow-lg active:scale-95"
                        >
                          Registrar Conductor
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Drivers List */}
                  <div className="space-y-4">
                    <h3 className="text-xs uppercase tracking-widest text-zinc-600 font-bold">Conductores Registrados</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {drivers.length === 0 ? (
                        <div className="col-span-full py-12 text-center bg-zinc-900/20 border border-dashed border-zinc-800 rounded-3xl">
                          <p className="text-zinc-500 text-xs italic">No hay conductores registrados en el sistema.</p>
                        </div>
                      ) : (
                        drivers.map(driver => (
                          <div key={driver.id} className="bg-zinc-900/50 border border-zinc-800 p-5 rounded-2xl flex justify-between items-center group hover:border-amber-500/30 transition-all">
                            <div className="flex items-center gap-4">
                              <div className="w-12 h-12 bg-zinc-950 rounded-full flex items-center justify-center border border-zinc-800">
                                <UserIcon className="w-6 h-6 text-zinc-700" />
                              </div>
                              <div className="space-y-0.5">
                                <p className="font-bold text-sm text-zinc-200">{driver.name}</p>
                                <p className="text-[10px] text-zinc-500">{driver.vehicle} • <span className="text-amber-500/70">{driver.plate}</span></p>
                                <p className="text-[10px] text-zinc-500">{driver.phone}</p>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-3">
                              <span className={`text-[8px] uppercase tracking-widest font-bold px-2 py-1 rounded-full ${driver.status === 'active' ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' : 'bg-red-500/10 text-red-500 border border-red-500/20'}`}>
                                {driver.status}
                              </span>
                              <button 
                                onClick={() => handleDeleteDriver(driver.id)}
                                className="p-2 text-zinc-700 hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-all"
                                title="Eliminar Conductor"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {step === 'home' && (
          <>
            {/* Client Booking Section (Primary) */}
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-8"
            >
              <div className="space-y-2">
                <h2 className="text-4xl font-serif italic">¿A dónde desea ir hoy?</h2>
                <p className="text-zinc-500">Experimente el transporte de lujo redefinido.</p>
              </div>

              <div className="bg-zinc-900/50 border border-zinc-800 rounded-[3rem] p-8 shadow-2xl backdrop-blur-sm space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div className="relative">
                      <div className="absolute left-4 top-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-amber-500" />
                      <input 
                        type="text" 
                        placeholder="Punto de partida"
                        value={pickup}
                        onChange={(e) => setPickup(e.target.value)}
                        className="w-full bg-zinc-950/50 border border-zinc-800 rounded-2xl py-4 pl-10 pr-4 focus:outline-none focus:border-amber-500/50 transition-colors text-sm"
                      />
                    </div>
                    <div className="relative">
                      <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                      <input 
                        type="text" 
                        placeholder="¿A dónde vamos?"
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        className="w-full bg-zinc-950/50 border border-zinc-800 rounded-2xl py-4 pl-10 pr-4 focus:outline-none focus:border-amber-500/50 transition-colors text-sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-4 p-6 bg-zinc-950/30 border border-zinc-800/50 rounded-2xl">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <p className="text-[9px] uppercase tracking-widest text-zinc-500 mb-1">Pasajero</p>
                        <p className="text-xs font-medium truncate text-zinc-300">{user?.displayName || 'Invitado'}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[9px] uppercase tracking-widest text-zinc-500 mb-1">Servicio</p>
                        <p className="text-xs font-medium text-zinc-300">RoyalWay VIP</p>
                      </div>
                    </div>
                    <button 
                      onClick={() => setIsPickerOpen(true)}
                      className="grid grid-cols-2 gap-4 w-full text-left hover:bg-zinc-800/50 p-2 -m-2 rounded-xl transition-colors"
                    >
                      <div>
                        <p className="text-[9px] uppercase tracking-widest text-zinc-500 mb-1">Fecha</p>
                        <p className="text-xs font-medium text-zinc-300">
                          {dateOptions.find(opt => opt.value === rideDate)?.label || rideDate}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[9px] uppercase tracking-widest text-zinc-500 mb-1">Hora</p>
                        <p className="text-xs font-medium text-zinc-300">{rideTime}</p>
                      </div>
                    </button>
                  </div>
                </div>

                <button 
                  onClick={() => pickup && destination && setStep('request')}
                  disabled={!pickup || !destination}
                  className="w-full bg-amber-500 text-black py-5 rounded-2xl font-bold text-lg hover:bg-amber-400 transition-all shadow-xl disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-amber-500"
                >
                  Ver Opciones de Viaje
                </button>
              </div>

              {/* Recent Destinations */}
              <div className="space-y-4">
                <h3 className="text-xs uppercase tracking-widest text-zinc-600 font-bold">Destinos Recientes</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {[
                    { name: 'Aeropuerto Internacional', addr: 'Terminal VIP, Puerta 4' },
                    { name: 'Hotel Ritz-Carlton', addr: 'Av. de la Castellana, 12' }
                  ].map((item, i) => (
                    <button key={i} className="flex items-center gap-4 p-4 bg-zinc-900/30 border border-zinc-900 rounded-2xl hover:bg-zinc-900/50 transition-colors text-left">
                      <div className="w-10 h-10 rounded-full bg-zinc-800 flex items-center justify-center">
                        <Clock className="w-5 h-5 text-zinc-500" />
                      </div>
                      <div>
                        <p className="font-medium">{item.name}</p>
                        <p className="text-xs text-zinc-500">{item.addr}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Premium Features */}
              <div className="grid grid-cols-3 gap-4 pt-4">
                {[
                  { icon: <Shield className="w-5 h-5" />, label: 'Seguro' },
                  { icon: <Star className="w-5 h-5" />, label: 'VIP' },
                  { icon: <Clock className="w-5 h-5" />, label: '24/7' }
                ].map((feature, i) => (
                  <div key={i} className="flex flex-col items-center gap-2 p-4 bg-zinc-900/20 border border-zinc-900/50 rounded-2xl">
                    <div className="text-amber-500/50">{feature.icon}</div>
                    <span className="text-[10px] uppercase tracking-widest text-zinc-500">{feature.label}</span>
                  </div>
                ))}
              </div>
            </motion.div>

            {/* Driver Section (Integrated) */}
            {userRole === 'driver' && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-6 bg-zinc-900/20 border border-zinc-800/50 p-8 rounded-[3rem]"
              >
                <div className="flex justify-between items-center">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Car className="w-5 h-5 text-amber-500" />
                      <h2 className="text-2xl font-serif italic">Solicitudes Disponibles</h2>
                    </div>
                    <p className="text-zinc-500 text-sm">Viajes pendientes en su zona.</p>
                  </div>
                  <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 rounded-full">
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span className="text-[10px] uppercase tracking-widest text-emerald-500 font-bold">En Línea</span>
                  </div>
                </div>

                <div className="space-y-4">
                  {availableRides.length === 0 ? (
                    <div className="bg-zinc-950/50 border border-zinc-900 rounded-3xl p-12 text-center space-y-4">
                      <div className="w-12 h-12 bg-zinc-900 rounded-full flex items-center justify-center mx-auto">
                        <Clock className="w-6 h-6 text-zinc-700" />
                      </div>
                      <p className="text-zinc-500 text-sm">Esperando nuevas solicitudes...</p>
                    </div>
                  ) : (
                    availableRides.map((ride) => (
                      <div 
                        key={ride.id}
                        className="bg-zinc-950/50 border border-zinc-900 rounded-3xl p-6 space-y-4 hover:border-amber-500/30 transition-colors"
                      >
                        <div className="flex justify-between items-start">
                          <div className="space-y-1">
                            <p className="text-[10px] uppercase tracking-widest text-amber-500 font-bold">Nueva Oportunidad</p>
                            <p className="text-lg font-bold">{ride.passengerName}</p>
                          </div>
                          <p className="text-2xl font-serif italic text-amber-500">${ride.price.toFixed(2)}</p>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-3">
                            <div className="flex items-start gap-3">
                              <div className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-500 flex-shrink-0" />
                              <p className="text-xs text-zinc-400">{ride.pickup.address}</p>
                            </div>
                            <div className="flex items-start gap-3">
                              <MapPin className="w-3.5 h-3.5 text-zinc-600 flex-shrink-0" />
                              <p className="text-xs text-zinc-400">{ride.destination.address}</p>
                            </div>
                          </div>
                          <div className="flex gap-3">
                            <div className="flex-1 bg-zinc-900/50 rounded-xl p-3 border border-zinc-800/50">
                              <p className="text-[8px] text-zinc-500 uppercase tracking-widest">Vehículo</p>
                              <p className="text-[10px] font-medium">{ride.vehicleName}</p>
                            </div>
                            <div className="flex-1 bg-zinc-900/50 rounded-xl p-3 border border-zinc-800/50">
                              <p className="text-[8px] text-zinc-500 uppercase tracking-widest">Hora</p>
                              <p className="text-[10px] font-medium">{ride.rideTime}</p>
                            </div>
                          </div>
                        </div>

                        <button 
                          onClick={() => handleAcceptRide(ride.id)}
                          className="w-full bg-zinc-900 text-amber-500 border border-amber-500/20 py-4 rounded-2xl font-bold hover:bg-amber-500 hover:text-black transition-all"
                        >
                          Aceptar Viaje
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </>
        )}

        {step === 'request' && (
          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="space-y-8"
          >
            <div className="flex items-center gap-4 mb-6">
              <button onClick={() => setStep('home')} className="p-2 hover:bg-zinc-900 rounded-full">
                <ChevronRight className="w-6 h-6 rotate-180" />
              </button>
              <h2 className="text-2xl font-serif italic">Seleccione su Vehículo</h2>
            </div>

            <div className="space-y-4">
              {RIDE_OPTIONS.map((option) => (
                <button 
                  key={option.id}
                  onClick={() => setSelectedRide(option)}
                  className={`w-full flex items-center justify-between p-6 rounded-3xl border transition-all ${
                    selectedRide?.id === option.id 
                      ? 'bg-amber-500/10 border-amber-500 shadow-[0_0_20px_rgba(245,158,11,0.1)]' 
                      : 'bg-zinc-900/30 border-zinc-800 hover:border-zinc-700'
                  }`}
                >
                  <div className="flex items-center gap-6">
                    <div className="p-3 bg-zinc-950 rounded-2xl border border-zinc-800">
                      {option.icon}
                    </div>
                    <div className="text-left">
                      <p className="text-lg font-bold">{option.name}</p>
                      <p className="text-sm text-zinc-500">{option.description}</p>
                      <p className="text-xs text-amber-500 mt-1 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> Llega en {option.eta}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xl font-serif italic text-amber-500">${option.price.toFixed(2)}</p>
                  </div>
                </button>
              ))}
            </div>

            {selectedRide && (
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-6 bg-zinc-900/50 border border-zinc-800 rounded-3xl space-y-4"
              >
                <h3 className="text-xs uppercase tracking-[0.3em] text-amber-500 font-bold">Resumen de Reserva</h3>
                <div className="grid grid-cols-2 gap-y-4 text-sm">
                  <div>
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Pasajero</p>
                    <p className="font-medium">{user?.displayName || 'Invitado'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Vehículo</p>
                    <p className="font-medium">{selectedRide.name}</p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Fecha</p>
                    <p className="font-medium">{new Date(rideDate).toLocaleDateString('es-ES', { day: '2-digit', month: 'long', year: 'numeric' })}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest mb-1">Hora</p>
                    <p className="font-medium">{rideTime}</p>
                  </div>
                </div>
                <div className="pt-4 border-t border-zinc-800 flex justify-between items-center">
                  <p className="text-xs text-zinc-500 uppercase tracking-widest">Total a Pagar</p>
                  <p className="text-2xl font-serif italic text-amber-500">${selectedRide.price.toFixed(2)}</p>
                </div>
              </motion.div>
            )}

            <div className="pb-12">
              <button 
                onClick={handleConfirmRide}
                disabled={!selectedRide}
                className="w-full bg-amber-500 text-black py-5 rounded-2xl font-bold text-lg hover:bg-amber-400 transition-colors disabled:opacity-50 shadow-2xl"
              >
                Confirmar {selectedRide?.name || 'Viaje'}
              </button>
            </div>
          </motion.div>
        )}

        {step === 'tracking' && (
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="space-y-8"
          >
            <div className="bg-zinc-900/50 border border-zinc-800 rounded-3xl p-8 text-center space-y-6">
              <div className="relative w-32 h-32 mx-auto">
                <motion.div 
                  animate={{ rotate: activeRide?.status === 'requested' ? 360 : 0 }}
                  transition={{ duration: 10, repeat: Infinity, ease: "linear" }}
                  className={`absolute inset-0 border-2 border-dashed rounded-full ${
                    activeRide?.status === 'accepted' ? 'border-emerald-500/30' : 'border-amber-500/30'
                  }`}
                />
                <div className={`absolute inset-4 rounded-full flex items-center justify-center shadow-2xl transition-colors duration-500 ${
                  activeRide?.status === 'accepted' 
                    ? 'bg-emerald-500 shadow-emerald-500/40' 
                    : 'bg-amber-500 shadow-amber-500/40'
                }`}>
                  {activeRide?.status === 'accepted' ? (
                    <CheckCircle2 className="w-12 h-12 text-black" />
                  ) : (
                    <Navigation className="w-12 h-12 text-black animate-pulse" />
                  )}
                </div>
              </div>
              
              <div className="space-y-2">
                <h2 className="text-3xl font-serif italic">
                  {activeRide?.status === 'accepted' ? '¡Chofer Asignado!' : 'Buscando su Chofer'}
                </h2>
                <p className="text-zinc-500">
                  {activeRide?.status === 'accepted' 
                    ? `${activeRide.driverName} está en camino a su ubicación.`
                    : 'Asignando el vehículo más cercano a su ubicación.'}
                </p>
              </div>

              {activeRide?.status === 'accepted' && (
                <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 flex items-center gap-4 text-left">
                  <div className="w-12 h-12 bg-zinc-950 rounded-full flex items-center justify-center border border-zinc-800">
                    <UserIcon className="w-6 h-6 text-emerald-500" />
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Su Chofer</p>
                    <p className="text-sm font-bold text-emerald-500">{activeRide.driverName}</p>
                  </div>
                </div>
              )}

              <div className="pt-8 border-t border-zinc-800 space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-left">
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Pasajero</p>
                    <p className="text-sm font-medium truncate">{activeRide?.passengerName || 'Invitado'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Vehículo</p>
                    <p className="text-sm font-medium">{activeRide?.vehicleName}</p>
                  </div>
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div className="text-left">
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Fecha</p>
                    <p className="text-sm font-medium">
                      {activeRide?.rideDate ? new Date(activeRide.rideDate).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }) : '-'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-zinc-500 uppercase tracking-widest">Hora Solicitud</p>
                    <p className="text-sm font-medium">{activeRide?.rideTime}</p>
                  </div>
                </div>

                <div className="pt-4 border-t border-zinc-800 flex justify-between items-center">
                  <p className="text-xs text-zinc-500 uppercase tracking-widest">Precio Estimado</p>
                  <p className="font-serif italic text-amber-500 text-2xl">${activeRide?.price?.toFixed(2)}</p>
                </div>
              </div>

              <button 
                onClick={handleCancelRide}
                className="w-full bg-zinc-950 border border-zinc-800 text-zinc-500 py-4 rounded-2xl hover:text-red-400 hover:border-red-400/30 transition-all"
              >
                Cancelar Solicitud
              </button>
            </div>
          </motion.div>
        )}
      </main>

      {/* Background Decorative Elements */}
      <div className="fixed bottom-0 left-0 w-full h-64 bg-gradient-to-t from-black to-transparent pointer-events-none z-0" />
    </div>
  );
}
