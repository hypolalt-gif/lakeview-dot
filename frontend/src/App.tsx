import { useState, useEffect } from 'react';
import axios from 'axios';
import { ArrowRight, Shield, X, CheckCircle2, LogOut, Clock, Calendar } from 'lucide-react';

export default function App() {
  const [currentPage, setCurrentPage] = useState<'home' | 'divisions' | 'about' | 'roadwork' | 'recruitment' | 'dashboard'>('home');

  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [roadworks, setRoadworks] = useState<any[]>([]);
  
  const [user, setUser] = useState<any>(null);
  const [employee, setEmployee] = useState<any>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Modal States
  const [isComplaintOpen, setIsComplaintOpen] = useState(false);
  const [isLoaOpen, setIsLoaOpen] = useState(false);
  const [formData, setFormData] = useState({ name: '', category: 'Employee Misconduct', subject: '', description: '' });
  const [loaData, setLoaData] = useState({ reason: '', startDate: '', expectedReturn: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // ⚠️ REPLACE THESE TWO LINES
  const DISCORD_INVITE_LINK = "https://discord.gg/N8sB6XTXxC";
  const CLIENT_ID = "1569636166414766182"; 
  
  const API_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3001';
  const REDIRECT_URI = "https://lakeview-dot-sage.vercel.app/";
  const DISCORD_LOGIN_URL = `https://discord.com/api/oauth2/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code&scope=identify`;

  useEffect(() => {
    const savedToken = localStorage.getItem('token');
    if (savedToken) {
      axios.get(`${API_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${savedToken}` } })
        .then(res => { setUser(res.data.user); setEmployee(res.data.employee); setCurrentPage('dashboard'); })
        .catch(() => localStorage.removeItem('token'));
    }

    const urlParams = new URLSearchParams(window.location.search);
    const code = urlParams.get('code');
    if (code && !savedToken) {
      setIsLoggingIn(true);
      axios.post(`${API_URL}/api/auth/discord-callback`, { code })
        .then(res => {
          localStorage.setItem('token', res.data.token);
          setUser(res.data.user); setEmployee(res.data.employee); setCurrentPage('dashboard');
          window.history.replaceState({}, document.title, "/"); 
        })
        .catch(err => alert(`Login failed: ${err.response?.data?.error || err.message}`))
        .finally(() => setIsLoggingIn(false));
    }

    const fetchData = () => {
      axios.get(`${API_URL}/api/announcements`).then(res => setAnnouncements(res.data)).catch(() => {});
      axios.get(`${API_URL}/api/roles`).then(res => {
        const counts: Record<string, number> = {};
        res.data.forEach((item: any) => { counts[item.role_name] = item.count; });
        setRoleCounts(counts);
      }).catch(() => {});
      axios.get(`${API_URL}/api/roadwork/public`).then(res => setRoadworks(res.data)).catch(() => {});
    };
    fetchData();
    const interval = setInterval(fetchData, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [API_URL]);

  const handleLogout = () => { localStorage.removeItem('token'); setUser(null); setEmployee(null); setCurrentPage('home'); };

  const handleComplaintSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setIsSubmitting(true);
    try {
      const res = await axios.post(`${API_URL}/api/complaints`, formData);
      setSuccessMsg(`Complaint submitted successfully. Case ID: ${res.data.complaintId}`);
      setFormData({ name: '', category: 'Employee Misconduct', subject: '', description: '' });
    } catch (err) { alert('Failed to submit complaint.'); }
    setIsSubmitting(false);
  };

  const handleLoaSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); setIsSubmitting(true);
    try {
      await axios.post(`${API_URL}/api/loa/request`, { ...loaData, discordId: user.discord_id });
      setSuccessMsg('LOA Request submitted successfully. Management has been notified in Discord.');
      setLoaData({ reason: '', startDate: '', expectedReturn: '' });
    } catch (err) { alert('Failed to submit LOA.'); }
    setIsSubmitting(false);
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString + 'Z');
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };
  const getCount = (roleName: string) => roleCounts[roleName] !== undefined ? roleCounts[roleName] : '-';

  // --- PAGES ---

  const HomePage = () => (
    <>
      <section className="bg-slate-50 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-16 lg:py-24 flex flex-col lg:flex-row items-center gap-12">
          <div className="flex-1 space-y-6">
            <span className="inline-block bg-orange-100 text-orange-700 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-widest">Official Department Portal</span>
            <h1 className="text-5xl lg:text-6xl font-black text-slate-900 leading-tight">Moving Lakeview <br /> Forward, Safely.</h1>
            <p className="text-lg text-slate-600 leading-relaxed max-w-lg">The Lakeview Department of Transportation is dedicated to maintaining our city's infrastructure, ensuring public safety, and keeping traffic flowing smoothly.</p>
            <div className="pt-4 flex items-center gap-4">
              <button onClick={() => setCurrentPage('divisions')} className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-8 py-3 rounded-md transition flex items-center gap-2">Explore Divisions <ArrowRight size={18} /></button>
              <button onClick={() => setIsComplaintOpen(true)} className="border-2 border-slate-300 hover:border-slate-400 text-slate-700 font-bold px-8 py-3 rounded-md transition">File a Complaint</button>
            </div>
          </div>
          <div className="flex-1 w-full"><div className="relative rounded-lg overflow-hidden shadow-xl border-4 border-white"><img src="/banner.png" alt="Lakeview DOT Recruitment" className="w-full h-auto object-cover" /></div></div>
        </div>
      </section>
      <section className="max-w-7xl mx-auto px-6 py-20 w-full">
        <div className="text-center mb-12"><h2 className="text-3xl font-bold text-slate-900 mb-4">Chain of Command</h2><p className="text-slate-600">The leadership structure of the Lakeview Department of Transportation.</p></div>
        <div className="grid lg:grid-cols-2 gap-12">
          <div className="space-y-6">
            <div className="bg-slate-900 text-white p-6 rounded-lg shadow-md border-l-4 border-orange-500"><h3 className="text-xs font-bold text-orange-400 uppercase tracking-widest mb-4">Executive Command</h3><ul className="space-y-4"><li className="flex justify-between border-b border-slate-700 pb-2"><span className="font-bold text-lg">Director</span><span className="text-slate-300">Hypol</span></li><li className="flex justify-between border-b border-slate-700 pb-2"><span className="font-bold text-lg">Deputy Director</span><span className="text-slate-300">Jacob</span></li><li className="flex justify-between"><span className="font-bold text-lg">Chief of Operations</span><span className="text-slate-300">Liam, TTU</span></li></ul></div>
            <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200"><h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Management & Supervision</h3><ul className="space-y-4"><li className="flex justify-between border-b border-slate-100 pb-2"><span className="font-bold">Management</span><span className="text-slate-600">Lucas</span></li><li className="flex justify-between border-b border-slate-100 pb-2"><span className="font-bold">Trial Management</span><span className="text-slate-600">Maxx</span></li><li className="flex justify-between border-b border-slate-100 pb-2"><span className="font-bold">Field Supervisor</span><span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-xs font-bold">{getCount('Field Supervisor')} Staff</span></li><li className="flex justify-between"><span className="font-bold">Crew Supervisor</span><span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-xs font-bold">{getCount('Crew Supervisor')} Staff</span></li></ul></div>
          </div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200"><h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Operator Ranks</h3><ul className="space-y-3">{[{ name: 'Specialist', color: 'text-purple-600', bg: 'bg-purple-50' },{ name: 'Senior Operator', color: 'text-blue-600', bg: 'bg-blue-50' },{ name: 'Operator', color: 'text-green-600', bg: 'bg-green-50' },{ name: 'Junior Operator', color: 'text-orange-600', bg: 'bg-orange-50' },{ name: 'Probationary', color: 'text-slate-600', bg: 'bg-slate-100' }].map((rank) => (<li key={rank.name} className="flex justify-between items-center p-3 border border-slate-100 rounded-md"><span className="font-bold text-slate-800">{rank.name}</span><span className={`${rank.bg} ${rank.color} px-3 py-1 rounded-full text-xs font-black tracking-wide`}>{getCount(rank.name)} Members</span></li>))}</ul></div>
        </div>
      </section>
      <section className="bg-slate-50 border-t border-slate-200 py-16">
        <div className="max-w-7xl mx-auto px-6 flex flex-col lg:flex-row gap-12">
          <div className="flex-1"><h2 className="text-2xl font-bold text-slate-900 mb-6">Latest Announcements</h2><div className="space-y-4">{announcements.length === 0 ? (<div className="bg-white p-5 rounded-lg border border-slate-200 shadow-sm text-sm text-slate-500 italic">No announcements have been posted yet.</div>) : (announcements.map((ann) => (<div key={ann.id} className="bg-white p-5 rounded-lg border border-slate-200 shadow-sm"><span className="text-xs font-bold text-orange-600 uppercase mb-2 block">{formatDate(ann.created_at)}</span><h3 className="text-lg font-bold text-slate-900">{ann.title}</h3><p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{ann.content}</p></div>)))}</div></div>
          <div className="w-full lg:w-1/3"><h2 className="text-2xl font-bold text-slate-900 mb-6">Our Fleet</h2><div className="bg-white rounded-lg overflow-hidden border border-slate-200 shadow-sm"><img src="/truck.png" alt="LC DOT Tow Truck" className="w-full h-64 object-cover" /><div className="p-5"><h3 className="text-lg font-bold text-slate-900">Ready for Deployment</h3><p className="text-sm text-slate-600 mt-2">Our fleet of specialized tow and utility vehicles keeps Lakeview moving during emergencies and major infrastructure projects.</p></div></div></div>
        </div>
      </section>
    </>
  );

  const DashboardPage = () => (
    <section className="bg-slate-100 min-h-screen py-12">
      <div className="max-w-7xl mx-auto px-6">
        <div className="mb-8 flex justify-between items-end"><div><h1 className="text-3xl font-black text-slate-900 tracking-tight">Welcome back, {employee?.display_name || user?.discord_username}</h1><p className="text-slate-500">Employee Dashboard Overview</p></div></div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-slate-900 rounded-xl shadow-lg p-6 text-white border-t-4 border-orange-500 col-span-1 md:col-span-1">
            <div className="flex items-center gap-4 mb-6"><div className="w-16 h-16 bg-orange-500 rounded-full flex items-center justify-center text-2xl font-black">{employee?.display_name ? employee.display_name[0] : 'U'}</div><div><h2 className="text-xl font-bold">{employee?.display_name || 'Unknown'}</h2><p className="text-orange-400 text-sm font-semibold">{employee?.rank || 'No Rank'}</p></div></div>
            <div className="space-y-3 text-sm"><div className="flex justify-between border-b border-slate-700 pb-2"><span className="text-slate-400">Employee ID</span><span className="font-mono">{employee?.employee_id || 'N/A'}</span></div><div className="flex justify-between border-b border-slate-700 pb-2"><span className="text-slate-400">Division</span><span>{employee?.division || 'N/A'}</span></div><div className="flex justify-between pb-2"><span className="text-slate-400">Duty Status</span><span className={employee?.is_on_duty ? 'text-green-400 font-bold' : 'text-slate-300'}>{employee?.is_on_duty ? '🟢 On Duty' : '⚪ Off Duty'}</span></div></div>
          </div>
          <div className="col-span-1 md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200"><div className="w-10 h-10 bg-blue-50 text-blue-600 rounded-lg flex items-center justify-center mb-4"><Clock size={20}/></div><p className="text-sm text-slate-500 font-bold uppercase tracking-wider">Total Hours</p><p className="text-3xl font-black text-slate-900 mt-1">{(employee?.total_hours || 0).toFixed(1)}</p></div>
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200"><div className="w-10 h-10 bg-green-50 text-green-600 rounded-lg flex items-center justify-center mb-4"><CheckCircle2 size={20}/></div><p className="text-sm text-slate-500 font-bold uppercase tracking-wider">Weekly Hours</p><p className="text-3xl font-black text-slate-900 mt-1">{(employee?.weekly_hours || 0).toFixed(1)}</p></div>
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 sm:col-span-2">
              <h3 className="font-bold text-slate-800 border-b pb-2 mb-4">Quick Links</h3>
              <div className="flex gap-4">
                <button className="text-sm font-bold text-orange-600 hover:underline">View Attendance Log</button>
                <button onClick={() => setIsLoaOpen(true)} className="text-sm font-bold text-orange-600 hover:underline">Request LOA</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );

  const DivisionsPage = () => (
    <section className="bg-slate-50 min-h-screen py-16">
      <div className="max-w-7xl mx-auto px-6">
        <div className="mb-12 text-center"><h1 className="text-4xl font-black text-slate-900 mb-4 tracking-tight uppercase">Divisional Information</h1><p className="text-slate-600 max-w-3xl mx-auto text-lg leading-relaxed">The Department of Transportation has many divisions. All of these divisions make up the Department of Transportation and allow us to work properly every single day.</p></div>
        <div className="grid md:grid-cols-2 gap-8 mb-16">
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500"><div className="flex items-center gap-4 mb-4"><img src="/ftb.png" alt="FTB Logo" className="h-14 w-14 object-contain" /><h3 className="text-xl font-bold text-slate-900">Field Training Bureau</h3></div><p className="text-sm text-slate-600 mb-4 leading-relaxed">The Field Training Bureau focuses on training new members, such as Probationary Operators or Cadets.</p><div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">Ran by @S | FTD | qeann_11</div></div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500"><div className="flex items-center gap-4 mb-4"><img src="/hod.png" alt="HOD Logo" className="h-14 w-14 object-contain" /><h3 className="text-xl font-bold text-slate-900">Heavy Operations Division</h3></div><p className="text-sm text-slate-600 mb-4 leading-relaxed">The Heavy Operations division focuses on complex operations involving heavy machinery.</p><div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">Ran by @CS | HOD | Alienbrown15 | 227</div></div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500"><div className="flex items-center gap-4 mb-4"><img src="/oos.png" alt="OOS Logo" className="h-14 w-14 object-contain" /><h3 className="text-xl font-bold text-slate-900">Office of Operator Standards</h3></div><p className="text-sm text-slate-600 mb-4 leading-relaxed">The Office of Operator Standards focuses on managing complaints made by civilians or by members of the Department.</p><div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">Led by @COO | lkmn_155 | 120</div></div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500"><div className="flex items-center gap-4 mb-4"><img src="/cod.png" alt="COD Logo" className="h-14 w-14 object-contain" /><h3 className="text-xl font-bold text-slate-900">Construction Operations Division</h3></div><p className="text-sm text-slate-600 mb-4 leading-relaxed">The Construction Operations Division focuses on keeping the roads maintained and up to safety standards.</p><div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">Led by @CS | FTS | COD | blackispanda</div></div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500"><div className="flex items-center gap-4 mb-4"><img src="/dot.png" alt="DOT Comms Logo" className="h-14 w-14 object-contain" /><h3 className="text-xl font-bold text-slate-900">DOT Communications Center</h3></div><p className="text-sm text-slate-600 mb-4 leading-relaxed">The DOT Communications Center is always looking for new members. This is a partnership with the Emergency Communications Center.</p></div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500"><div className="flex items-center gap-4 mb-4"><img src="/ccd.png" alt="CCD Logo" className="h-14 w-14 object-contain" /><h3 className="text-xl font-bold text-slate-900">Community Coordination Division</h3></div><p className="text-sm text-slate-600 mb-4 leading-relaxed">The Community Coordination Division is a highly specialized division in LKDOT providing mass shifts, newsletters, and important news!</p><div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">Led by @Addie (Add2022_2)</div></div>
        </div>
        <div className="bg-slate-900 text-white p-6 rounded-lg shadow-md border-l-4 border-orange-500 text-center"><p className="text-sm font-medium">Divisional oversight is <strong className="text-orange-400">Maxx</strong>. He coordinates divisions, ensures announcements are approved, and helps pick the divisional command board.</p></div>
      </div>
    </section>
  );

  const AboutPage = () => (
    <section className="bg-slate-50 min-h-screen py-16">
      <div className="max-w-4xl mx-auto px-6">
        <div className="text-center mb-12"><h1 className="text-4xl font-black text-slate-900 mb-4 tracking-tight uppercase">About the Department</h1><p className="text-lg text-slate-600">Serving the citizens of Lakeview City.</p></div>
        <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 border-l-4 border-l-orange-500 mb-10"><h2 className="text-sm font-bold text-orange-600 uppercase tracking-widest mb-3">Message from the Director</h2><p className="text-slate-700 leading-relaxed italic">"Greetings! Welcome to LKDOT, I am hypol17, the director, and I am very excited for the future of the department! We have many new things coming!"</p></div>
        <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 mb-10"><h2 className="text-xl font-bold text-slate-900 mb-4">Our Mission</h2><p className="text-slate-600 leading-relaxed mb-4">The Department of Transportation is a department responsible for managing and maintaining transportation systems.</p><p className="text-slate-600 leading-relaxed">We respond to roadway incidents, assist other emergency services, and manage construction or road closure operations across the city.</p><div className="mt-6 pt-4 border-t border-slate-100 text-sm font-semibold text-slate-500">Established in 2026.</div></div>
        <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 mb-10"><h2 className="text-xl font-bold text-slate-900 mb-6">Code of Conduct</h2><div className="space-y-6"><div><h3 className="font-bold text-slate-800 mb-2">Representation</h3><p className="text-slate-600 text-sm leading-relaxed">All operators within the Department are expected to wear appropriate uniforms and accessories. Personnel are expected to follow all department policies and utilize proper SPaG.</p></div><div><h3 className="font-bold text-slate-800 mb-2">Communications</h3><p className="text-slate-600 text-sm leading-relaxed">Department personnel should not interrupt others unless their peers are at risk. Operators are expected to be respectful and subordinate towards members of the supervisory board.</p></div></div></div>
      </div>
    </section>
  );

  const RoadworkPage = () => (
    <section className="bg-slate-50 min-h-screen py-16">
      <div className="max-w-5xl mx-auto px-6">
        <div className="mb-12"><h1 className="text-4xl font-black text-slate-900 mb-4 tracking-tight uppercase">Active Roadwork & Closures</h1><p className="text-slate-600 text-lg">The following construction projects and road closures are currently active or scheduled within Lakeview City.</p></div>
        {roadworks.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-lg border border-slate-200 shadow-sm"><CheckCircle2 size={48} className="text-green-500 mx-auto mb-4" /><h3 className="text-xl font-bold text-slate-900 mb-2">All Clear</h3><p className="text-slate-500">There are currently no active roadwork projects.</p></div>
        ) : (
          <div className="space-y-4">{roadworks.map((rw, index) => (<div key={index} className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden flex flex-col md:flex-row"><div className={`p-6 md:w-48 flex flex-col justify-center items-center text-center border-b md:border-b-0 md:border-r border-slate-200 ${rw.status === 'In Progress' ? 'bg-orange-50' : rw.status === 'Scheduled' ? 'bg-blue-50' : 'bg-slate-50'}`}><span className={`text-xs font-black uppercase tracking-widest mb-2 ${rw.status === 'In Progress' ? 'text-orange-600' : rw.status === 'Scheduled' ? 'text-blue-600' : 'text-slate-600'}`}>{rw.status}</span></div><div className="p-6 flex-1"><div className="flex items-start justify-between mb-2"><h3 className="text-xl font-bold text-slate-900">{rw.location}</h3><span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-1 rounded">{rw.work_type}</span></div><p className="text-sm text-slate-600 mb-4">{rw.description}</p></div></div>))}</div>
        )}
      </div>
    </section>
  );

  const RecruitmentPage = () => (
    <section className="bg-slate-50 min-h-screen">
      <div className="bg-slate-900 text-white py-20 px-6 border-b-4 border-orange-500"><div className="max-w-4xl mx-auto text-center"><h1 className="text-5xl font-black mb-6 tracking-tight">Join the LKDOT Team</h1><p className="text-xl text-slate-300 leading-relaxed mb-8">Are you looking for a way to give back to the community? We are actively recruiting dedicated individuals to join our ranks.</p><a href={DISCORD_INVITE_LINK} target="_blank" rel="noopener noreferrer" className="inline-block bg-orange-600 hover:bg-orange-500 text-white text-lg font-bold uppercase tracking-wide px-10 py-4 rounded-md transition">Open Application Form</a></div></div>
    </section>
  );

  return (
    <div className="min-h-screen bg-white font-sans text-slate-800 flex flex-col relative">
      
      {/* COMPLAINT MODAL */}
      {isComplaintOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="bg-slate-900 px-6 py-4 flex justify-between items-center border-b-4 border-orange-500"><h3 className="text-white font-bold text-lg flex items-center gap-2"><Shield size={18}/> File an OOS Complaint</h3><button onClick={() => { setIsComplaintOpen(false); setSuccessMsg(''); }} className="text-slate-400 hover:text-white"><X size={20}/></button></div>
            <div className="p-6">
              {successMsg ? (<div className="text-center py-8"><h4 className="text-xl font-bold text-slate-900 mb-2">Complaint Filed</h4><p className="text-slate-600 text-sm mb-4">{successMsg}</p></div>) : (
                <form onSubmit={handleComplaintSubmit} className="space-y-4">
                  <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Your Name (Optional)</label><input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm" placeholder="John Doe" /></div>
                  <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Category</label><select value={formData.category} onChange={e => setFormData({...formData, category: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm"><option>Employee Misconduct</option><option>Abuse of Authority</option><option>Unprofessional Conduct</option><option>Policy Violation</option></select></div>
                  <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Regarding</label><input type="text" required value={formData.subject} onChange={e => setFormData({...formData, subject: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm" placeholder="Officer Smith" /></div>
                  <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Description</label><textarea required rows={4} value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm"></textarea></div>
                  <button type="submit" disabled={isSubmitting} className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded transition">{isSubmitting ? 'Submitting...' : 'Submit to OOS'}</button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* LOA MODAL */}
      {isLoaOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="bg-slate-900 px-6 py-4 flex justify-between items-center border-b-4 border-orange-500"><h3 className="text-white font-bold text-lg flex items-center gap-2"><Calendar size={18}/> Request Leave of Absence</h3><button onClick={() => { setIsLoaOpen(false); setSuccessMsg(''); }} className="text-slate-400 hover:text-white"><X size={20}/></button></div>
            <div className="p-6">
              {successMsg ? (<div className="text-center py-8"><h4 className="text-xl font-bold text-slate-900 mb-2">LOA Submitted</h4><p className="text-slate-600 text-sm mb-4">{successMsg}</p></div>) : (
                <form onSubmit={handleLoaSubmit} className="space-y-4">
                  <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Reason for Leave</label><input type="text" required value={loaData.reason} onChange={e => setLoaData({...loaData, reason: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm" placeholder="Vacation, School, etc." /></div>
                  <div className="grid grid-cols-2 gap-4">
                    <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Start Date</label><input type="date" required value={loaData.startDate} onChange={e => setLoaData({...loaData, startDate: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm" /></div>
                    <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Return Date</label><input type="date" required value={loaData.expectedReturn} onChange={e => setLoaData({...loaData, expectedReturn: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm" /></div>
                  </div>
                  <button type="submit" disabled={isSubmitting} className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded transition">{isSubmitting ? 'Submitting...' : 'Submit LOA'}</button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TOP BAR */}
      <div className="bg-slate-100 text-slate-600 text-xs px-6 py-2 flex justify-between items-center border-b border-slate-200">
        <div className="flex items-center gap-2"><span>An Official Website of Lakeview City Roleplay</span></div>
        <div className="flex gap-4 font-semibold items-center">
          {user ? (<><button onClick={() => setCurrentPage('dashboard')} className="text-orange-600 font-bold hover:underline">My Dashboard</button><span className="text-slate-300">|</span><button onClick={handleLogout} className="flex items-center gap-1 hover:text-red-500 transition"><LogOut size={14}/> Logout</button></>) : (<><a href={DISCORD_LOGIN_URL} className="hover:text-orange-600 transition flex items-center gap-1">{isLoggingIn ? 'Logging in...' : 'Employee Portal Login'}</a><span className="text-slate-300">|</span><a href="#" className="hover:text-orange-600 transition">Contact Us</a></>)}
        </div>
      </div>

      <header className="bg-white sticky top-0 z-50 shadow-sm border-b-2 border-orange-600">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => setCurrentPage('home')}><img src="/logo.png" alt="Lakeview Logo" className="h-12 w-12 rounded-full object-cover" /><div className="flex flex-col border-l-2 border-slate-200 pl-3"><span className="text-lg font-black text-slate-900 tracking-tight uppercase leading-none">Lakeview DOT</span><span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-1">Department of Transportation</span></div></div>
          <nav className="hidden lg:flex items-center gap-8 text-sm font-bold text-slate-700 uppercase tracking-wide">
            <button onClick={() => setCurrentPage('home')} className={`${currentPage === 'home' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Home</button>
            <button onClick={() => setCurrentPage('about')} className={`${currentPage === 'about' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>About</button>
            <button onClick={() => setCurrentPage('divisions')} className={`${currentPage === 'divisions' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Divisions</button>
            <button onClick={() => setCurrentPage('roadwork')} className={`${currentPage === 'roadwork' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Roadwork</button>
            <button onClick={() => setCurrentPage('recruitment')} className={`${currentPage === 'recruitment' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Recruitment</button>
            <button onClick={() => setIsComplaintOpen(true)} className="text-slate-700 hover:text-orange-600 transition uppercase font-bold">File a Complaint</button>
          </nav>
          <a href={DISCORD_INVITE_LINK} target="_blank" rel="noopener noreferrer" className="bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold uppercase tracking-wide px-6 py-3 rounded-md transition shadow-sm inline-block">Apply Now</a>
        </div>
      </header>

      {currentPage === 'home' && <HomePage />}
      {currentPage === 'divisions' && <DivisionsPage />}
      {currentPage === 'about' && <AboutPage />}
      {currentPage === 'roadwork' && <RoadworkPage />}
      {currentPage === 'recruitment' && <RecruitmentPage />}
      {currentPage === 'dashboard' && <DashboardPage />}

      <footer className="bg-white border-t border-slate-200 py-10 px-6 mt-auto">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          <div className="md:col-span-6 flex flex-col sm:flex-row gap-5 items-start">
            <img src="/logo.png" alt="Lakeview DOT Seal" className="h-20 w-20 object-cover shrink-0" />
            <div className="space-y-2"><h4 className="text-orange-700 font-bold text-lg leading-tight">Lakeview City Department of Transportation</h4><p className="text-sm text-slate-700">Site maintained by Lakeview City Department of Transportation</p><p className="text-sm text-slate-700">Site created by Hypol17 - Current department director.</p></div>
          </div>
        </div>
      </footer>
    </div>
  );
}