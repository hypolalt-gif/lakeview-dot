import { useState, useEffect } from 'react';
import axios from 'axios';
import { ArrowRight, Shield, X, CheckCircle2, MapPin, Calendar, Users, FileText, Star } from 'lucide-react';

export default function App() {
  const [currentPage, setCurrentPage] = useState<'home' | 'divisions' | 'about' | 'roadwork' | 'recruitment'>('home');

  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [roleCounts, setRoleCounts] = useState<Record<string, number>>({});
  const [roadworks, setRoadworks] = useState<any[]>([]);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({ name: '', category: 'Employee Misconduct', subject: '', description: '' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // 👇 PUT YOUR DISCORD INVITE LINK HERE 👇
  const DISCORD_INVITE_LINK = "YOUR_DISCORD_INVITE_LINK_HERE";

  useEffect(() => {
    const fetchData = () => {
      axios.get('http://localhost:3001/api/announcements')
        .then(res => setAnnouncements(res.data))
        .catch(err => console.error("Failed to load announcements", err));

      axios.get('http://localhost:3001/api/roles')
        .then(res => {
          const counts: Record<string, number> = {};
          res.data.forEach((item: any) => { counts[item.role_name] = item.count; });
          setRoleCounts(counts);
        })
        .catch(err => console.error("Failed to load role counts", err));

      axios.get('http://localhost:3001/api/roadwork/public')
        .then(res => setRoadworks(res.data))
        .catch(err => console.error("Failed to load roadwork", err));
    };

    fetchData();
    const interval = setInterval(fetchData, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  const formatDate = (dateString: string) => {
    const date = new Date(dateString + 'Z');
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const getCount = (roleName: string) => roleCounts[roleName] !== undefined ? roleCounts[roleName] : '-';

  const handleComplaintSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await axios.post('http://localhost:3001/api/complaints', formData);
      setSuccessMsg(`Complaint submitted successfully. Case ID: ${res.data.complaintId}`);
      setFormData({ name: '', category: 'Employee Misconduct', subject: '', description: '' });
    } catch (err) {
      alert('Failed to submit complaint. Please try again.');
    }
    setIsSubmitting(false);
  };

  const HomePage = () => (
    <>
      <section className="bg-slate-50 border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-16 lg:py-24 flex flex-col lg:flex-row items-center gap-12">
          <div className="flex-1 space-y-6">
            <span className="inline-block bg-orange-100 text-orange-700 font-bold px-3 py-1 rounded-full text-xs uppercase tracking-widest">Official Department Portal</span>
            <h1 className="text-5xl lg:text-6xl font-black text-slate-900 leading-tight">Moving Lakeview <br /> Forward, Safely.</h1>
            <p className="text-lg text-slate-600 leading-relaxed max-w-lg">
              The Lakeview Department of Transportation is dedicated to maintaining our city's infrastructure, ensuring public safety, and keeping traffic flowing smoothly.
            </p>
            <div className="pt-4 flex items-center gap-4">
              <button onClick={() => setCurrentPage('divisions')} className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-8 py-3 rounded-md transition flex items-center gap-2">
                Explore Divisions <ArrowRight size={18} />
              </button>
              <button onClick={() => setIsModalOpen(true)} className="border-2 border-slate-300 hover:border-slate-400 text-slate-700 font-bold px-8 py-3 rounded-md transition">File a Complaint</button>
            </div>
          </div>
          <div className="flex-1 w-full">
            <div className="relative rounded-lg overflow-hidden shadow-xl border-4 border-white">
              <img src="/banner.png" alt="Lakeview DOT Recruitment" className="w-full h-auto object-cover" />
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-6 py-20 w-full">
        <div className="text-center mb-12">
          <h2 className="text-3xl font-bold text-slate-900 mb-4">Chain of Command</h2>
          <p className="text-slate-600">The leadership structure of the Lakeview Department of Transportation.</p>
        </div>

        <div className="grid lg:grid-cols-2 gap-12">
          <div className="space-y-6">
            <div className="bg-slate-900 text-white p-6 rounded-lg shadow-md border-l-4 border-orange-500">
              <h3 className="text-xs font-bold text-orange-400 uppercase tracking-widest mb-4">Executive Command</h3>
              <ul className="space-y-4">
                <li className="flex justify-between border-b border-slate-700 pb-2"><span className="font-bold text-lg">Director</span><span className="text-slate-300">Hypol</span></li>
                <li className="flex justify-between border-b border-slate-700 pb-2"><span className="font-bold text-lg">Deputy Director</span><span className="text-slate-300">Jacob</span></li>
                <li className="flex justify-between"><span className="font-bold text-lg">Chief of Operations</span><span className="text-slate-300">Liam, TTU</span></li>
              </ul>
            </div>

            <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Management & Supervision</h3>
              <ul className="space-y-4">
                <li className="flex justify-between border-b border-slate-100 pb-2"><span className="font-bold">Management</span><span className="text-slate-600">Lucas</span></li>
                <li className="flex justify-between border-b border-slate-100 pb-2"><span className="font-bold">Trial Management</span><span className="text-slate-600">Maxx</span></li>
                <li className="flex justify-between border-b border-slate-100 pb-2"><span className="font-bold">Field Supervisor</span><span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-xs font-bold">{getCount('Field Supervisor')} Staff</span></li>
                <li className="flex justify-between"><span className="font-bold">Crew Supervisor</span><span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded text-xs font-bold">{getCount('Crew Supervisor')} Staff</span></li>
              </ul>
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200">
            <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest mb-4">Operator Ranks</h3>
            <ul className="space-y-3">
              {[
                { name: 'Specialist', color: 'text-purple-600', bg: 'bg-purple-50' },
                { name: 'Senior Operator', color: 'text-blue-600', bg: 'bg-blue-50' },
                { name: 'Operator', color: 'text-green-600', bg: 'bg-green-50' },
                { name: 'Junior Operator', color: 'text-orange-600', bg: 'bg-orange-50' },
                { name: 'Probationary', color: 'text-slate-600', bg: 'bg-slate-100' }
              ].map((rank) => (
                <li key={rank.name} className="flex justify-between items-center p-3 border border-slate-100 rounded-md">
                  <span className="font-bold text-slate-800">{rank.name}</span>
                  <span className={`${rank.bg} ${rank.color} px-3 py-1 rounded-full text-xs font-black tracking-wide`}>{getCount(rank.name)} Members</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="bg-slate-50 border-t border-slate-200 py-16">
        <div className="max-w-7xl mx-auto px-6 flex flex-col lg:flex-row gap-12">
          <div className="flex-1">
            <h2 className="text-2xl font-bold text-slate-900 mb-6">Latest Announcements</h2>
            <div className="space-y-4">
              {announcements.length === 0 ? (
                <div className="bg-white p-5 rounded-lg border border-slate-200 shadow-sm text-sm text-slate-500 italic">No announcements have been posted yet.</div>
              ) : (
                announcements.map((ann) => (
                  <div key={ann.id} className="bg-white p-5 rounded-lg border border-slate-200 shadow-sm">
                    <span className="text-xs font-bold text-orange-600 uppercase mb-2 block">{formatDate(ann.created_at)}</span>
                    <h3 className="text-lg font-bold text-slate-900">{ann.title}</h3>
                    <p className="text-sm text-slate-600 mt-2 whitespace-pre-wrap">{ann.content}</p>
                  </div>
                ))
              )}
            </div>
          </div>
          <div className="w-full lg:w-1/3">
            <h2 className="text-2xl font-bold text-slate-900 mb-6">Our Fleet</h2>
            <div className="bg-white rounded-lg overflow-hidden border border-slate-200 shadow-sm">
              <img src="/truck.png" alt="LC DOT Tow Truck" className="w-full h-64 object-cover" />
              <div className="p-5">
                <h3 className="text-lg font-bold text-slate-900">Ready for Deployment</h3>
                <p className="text-sm text-slate-600 mt-2">Our fleet of specialized tow and utility vehicles keeps Lakeview moving during emergencies and major infrastructure projects.</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );

  const DivisionsPage = () => (
    <section className="bg-slate-50 min-h-screen py-16">
      <div className="max-w-7xl mx-auto px-6">
        
        <div className="mb-12 text-center">
          <h1 className="text-4xl font-black text-slate-900 mb-4 tracking-tight uppercase">Divisional Information</h1>
          <p className="text-slate-600 max-w-3xl mx-auto text-lg leading-relaxed">
            The Department of Transportation has many divisions. All of these divisions make up the Department of Transportation and allow us to work properly every single day. You can view the current divisions below.
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-8 mb-16">
          
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500">
            <div className="flex items-center gap-4 mb-4">
              <img src="/ftb.png" alt="FTB Logo" className="h-14 w-14 object-contain" />
              <h3 className="text-xl font-bold text-slate-900">Field Training Bureau</h3>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              The Field Training Bureau focuses on training new members, such as Probationary Operators or Cadets. Their mission is to make sure the Department of Transportation has well-trained operators.
            </p>
            <div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">
              Ran by @S | FTD | qeann_11
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500">
            <div className="flex items-center gap-4 mb-4">
              <img src="/hod.png" alt="HOD Logo" className="h-14 w-14 object-contain" />
              <h3 className="text-xl font-bold text-slate-900">Heavy Operations Division</h3>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              The Heavy Operations division focuses on complex operations involving heavy machinery. They manage tasks such as lifting a vehicle out of water, including rivers and lakes. Their mission is to operate heavy machinery with care and safety.
            </p>
            <div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">
              Ran by @CS | HOD | Alienbrown15 | 227
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500">
            <div className="flex items-center gap-4 mb-4">
              <img src="/oos.png" alt="OOS Logo" className="h-14 w-14 object-contain" />
              <h3 className="text-xl font-bold text-slate-900">Office of Operator Standards</h3>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              The Office of Operator Standards focuses on managing complaints made by civilians or by members of the Department of Transportation. Their mission is to handle every report with care and responsibility.
            </p>
            <div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">
              Led by @COO | lkmn_155 | 120
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500">
            <div className="flex items-center gap-4 mb-4">
              <img src="/cod.png" alt="COD Logo" className="h-14 w-14 object-contain" />
              <h3 className="text-xl font-bold text-slate-900">Construction Operations Division</h3>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              The Construction Operations Division focuses on keeping the roads maintained and up to safety standards. They are tasked with creating new roads, repairing roads, and working on projects for the city.
            </p>
            <div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">
              Led by @CS | FTS | COD | blackispanda
            </div>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500">
            <div className="flex items-center gap-4 mb-4">
              <img src="/dot.png" alt="DOT Comms Logo" className="h-14 w-14 object-contain" />
              <h3 className="text-xl font-bold text-slate-900">DOT Communications Center</h3>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              The DOT Communications Center is always looking for new members. As a certified and fully trained member, you are expected to dispatch for DOT using advanced tools that ECC provided. This is a partnership with the Emergency Communications Center. In order to join, you must meet all requirements below.
            </p>
          </div>

          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 border-t-4 border-t-orange-500">
            <div className="flex items-center gap-4 mb-4">
              <img src="/ccd.png" alt="CCD Logo" className="h-14 w-14 object-contain" />
              <h3 className="text-xl font-bold text-slate-900">Community Coordination Division</h3>
            </div>
            <p className="text-sm text-slate-600 mb-4 leading-relaxed">
              The Community Coordination Division is a highly specialized division in LKDOT providing the department with mass shifts, newsletters, important news, and more! To apply, review requirements below!
            </p>
            <div className="text-xs font-semibold text-slate-500 bg-slate-100 p-2 rounded">
              Led by @Addie (Add2022_2)
            </div>
          </div>
        </div>

        <div className="bg-slate-900 text-white p-6 rounded-lg shadow-md border-l-4 border-orange-500 text-center">
          <p className="text-sm font-medium">
            Divisional oversight is <strong className="text-orange-400">Maxx</strong>. He coordinates divisions, ensures announcements are approved, and helps pick the divisional command board.
          </p>
        </div>

      </div>
    </section>
  );

  const AboutPage = () => (
    <section className="bg-slate-50 min-h-screen py-16">
      <div className="max-w-4xl mx-auto px-6">
        
        <div className="text-center mb-12">
          <h1 className="text-4xl font-black text-slate-900 mb-4 tracking-tight uppercase">About the Department</h1>
          <p className="text-lg text-slate-600">Serving the citizens of Lakeview City.</p>
        </div>

        <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 border-l-4 border-l-orange-500 mb-10">
          <h2 className="text-sm font-bold text-orange-600 uppercase tracking-widest mb-3">Message from the Director</h2>
          <p className="text-slate-700 leading-relaxed italic">
            "Greetings! Welcome to LKDOT, I am hypol17, the director, and I am very excited for the future of the department! We have many new things coming!"
          </p>
        </div>

        <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 mb-10">
          <h2 className="text-xl font-bold text-slate-900 mb-4">Our Mission</h2>
          <p className="text-slate-600 leading-relaxed mb-4">
            The Department of Transportation is a department responsible for managing and maintaining transportation systems. Our personnel handle duties such as traffic control, road maintenance, and vehicle towing when applicable.
          </p>
          <p className="text-slate-600 leading-relaxed">
            We respond to roadway incidents, assist other emergency services, and manage construction or road closure operations across the city.
          </p>
          <div className="mt-6 pt-4 border-t border-slate-100 text-sm font-semibold text-slate-500">
            Established in 2026.
          </div>
        </div>

        <div className="bg-white p-8 rounded-lg shadow-sm border border-slate-200 mb-10">
          <h2 className="text-xl font-bold text-slate-900 mb-6">Code of Conduct</h2>
          
          <div className="space-y-6">
            <div>
              <h3 className="font-bold text-slate-800 mb-2">Representation</h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                All operators within the Department are expected to wear appropriate uniforms and accessories. Personnel are expected to follow all department policies and utilize proper Spelling, Punctuation, and Grammar (SPaG) when representing the Department.
              </p>
            </div>
            <div>
              <h3 className="font-bold text-slate-800 mb-2">Communications</h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                Department personnel should not interrupt others unless their peers are at risk. Operators are expected to be respectful and subordinate towards members of the supervisory board. Personnel are expected to proactively inform others of issues they observe.
              </p>
            </div>
            <div>
              <h3 className="font-bold text-slate-800 mb-2">Chain of Command</h3>
              <p className="text-slate-600 text-sm leading-relaxed">
                All department personnel are expected to follow the department chain of command. The misuse or abuse of permissions is strictly prohibited. All operators are expected to listen to instructions from higher-ranking members of the department.
              </p>
            </div>
          </div>

          <div className="mt-6 bg-slate-50 p-4 border border-slate-200 rounded-md flex items-start gap-3">
            <Shield size={20} className="text-orange-600 shrink-0 mt-0.5" />
            <p className="text-sm text-slate-700">
              To report any member of our department, please use the <strong>/operator-report</strong> command in our Discord server or submit a complaint through the website.
            </p>
          </div>
        </div>

        <div className="bg-slate-900 text-white p-8 rounded-lg shadow-md border-t-4 border-t-orange-500">
          <h2 className="text-xl font-bold mb-6 text-white">Application Requirements</h2>
          <p className="text-slate-300 text-sm mb-6">Before applying, you must meet the following requirements:</p>
          <ul className="space-y-4">
            <li className="flex items-center gap-3">
              <CheckCircle2 size={20} className="text-orange-400 shrink-0" />
              <span className="text-sm">Be at least thirteen (13) years of age.</span>
            </li>
            <li className="flex items-center gap-3">
              <CheckCircle2 size={20} className="text-orange-400 shrink-0" />
              <span className="text-sm">Have a strong understanding of department guidelines and server regulations.</span>
            </li>
            <li className="flex items-center gap-3">
              <CheckCircle2 size={20} className="text-orange-400 shrink-0" />
              <span className="text-sm">Demonstrate maturity, professionalism, and consistent activity within the community.</span>
            </li>
          </ul>
          
          <div className="mt-8">
            <a 
              href={DISCORD_INVITE_LINK} 
              target="_blank" 
              rel="noopener noreferrer"
              className="inline-block bg-orange-600 hover:bg-orange-500 text-white font-bold uppercase tracking-wide px-6 py-3 rounded-md transition shadow-sm"
            >
              Start Application
            </a>
          </div>
        </div>

      </div>
    </section>
  );

  const RoadworkPage = () => (
    <section className="bg-slate-50 min-h-screen py-16">
      <div className="max-w-5xl mx-auto px-6">
        
        <div className="mb-12">
          <h1 className="text-4xl font-black text-slate-900 mb-4 tracking-tight uppercase">Active Roadwork & Closures</h1>
          <p className="text-slate-600 text-lg">
            The following construction projects and road closures are currently active or scheduled within Lakeview City. Please plan your routes accordingly.
          </p>
        </div>

        {roadworks.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-lg border border-slate-200 shadow-sm">
            <CheckCircle2 size={48} className="text-green-500 mx-auto mb-4" />
            <h3 className="text-xl font-bold text-slate-900 mb-2">All Clear</h3>
            <p className="text-slate-500">There are currently no active roadwork projects or closures. Drive safely!</p>
          </div>
        ) : (
          <div className="space-y-4">
            {roadworks.map((rw, index) => (
              <div key={index} className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden flex flex-col md:flex-row">
                
                <div className={`p-6 md:w-48 flex flex-col justify-center items-center text-center border-b md:border-b-0 md:border-r border-slate-200 ${
                  rw.status === 'In Progress' ? 'bg-orange-50' : 
                  rw.status === 'Scheduled' ? 'bg-blue-50' : 'bg-slate-50'
                }`}>
                  <span className={`text-xs font-black uppercase tracking-widest mb-2 ${
                    rw.status === 'In Progress' ? 'text-orange-600' : 
                    rw.status === 'Scheduled' ? 'text-blue-600' : 'text-slate-600'
                  }`}>
                    {rw.status}
                  </span>
                  <div className="flex flex-col gap-1 text-xs text-slate-500 font-medium">
                    <span className="flex items-center justify-center gap-1"><Calendar size={12}/> {rw.proposed_start}</span>
                    <span className="text-slate-300">to</span>
                    <span className="flex items-center justify-center gap-1"><Calendar size={12}/> {rw.proposed_end}</span>
                  </div>
                </div>

                <div className="p-6 flex-1">
                  <div className="flex items-start justify-between mb-2">
                    <h3 className="text-xl font-bold text-slate-900">{rw.location}</h3>
                    <span className="bg-slate-100 text-slate-600 text-xs font-bold px-2 py-1 rounded">{rw.work_type}</span>
                  </div>
                  
                  <p className="text-sm text-slate-600 mb-4">{rw.description}</p>
                  
                  <div className="flex items-center gap-2 text-sm font-semibold text-orange-600 bg-orange-50 w-fit px-3 py-1 rounded-sm">
                    <MapPin size={14} /> {rw.road_affected}
                  </div>
                </div>

              </div>
            ))}
          </div>
        )}

      </div>
    </section>
  );

  const RecruitmentPage = () => (
    <section className="bg-slate-50 min-h-screen">
      
      {/* Recruitment Hero */}
      <div className="bg-slate-900 text-white py-20 px-6 border-b-4 border-orange-500">
        <div className="max-w-4xl mx-auto text-center">
          <h1 className="text-5xl font-black mb-6 tracking-tight">Join the LKDOT Team</h1>
          <p className="text-xl text-slate-300 leading-relaxed mb-8">
            Are you looking for a way to give back to the community? Do you want to help keep Lakeview City moving? We are actively recruiting dedicated individuals to join our ranks.
          </p>
          <a 
            href={DISCORD_INVITE_LINK} 
            target="_blank" 
            rel="noopener noreferrer"
            className="inline-block bg-orange-600 hover:bg-orange-500 text-white text-lg font-bold uppercase tracking-wide px-10 py-4 rounded-md transition shadow-lg shadow-orange-600/30"
          >
            Open Application Form
          </a>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-6 py-16">
        
        {/* Why Join */}
        <div className="text-center mb-16">
          <h2 className="text-3xl font-bold text-slate-900 mb-4">Why Work With Us?</h2>
          <p className="text-slate-600 max-w-2xl mx-auto">Joining the DOT is more than just a badge. It is an opportunity to learn, lead, and make a real impact in the city.</p>
        </div>

        <div className="grid md:grid-cols-3 gap-8 mb-20">
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 text-center">
            <div className="w-16 h-16 bg-orange-100 text-orange-600 rounded-full flex items-center justify-center mx-auto mb-4">
              <Users size={28} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 mb-2">Serve the Community</h3>
            <p className="text-sm text-slate-600">Help citizens, manage traffic incidents, and keep the roads safe for everyone.</p>
          </div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 text-center">
            <div className="w-16 h-16 bg-orange-100 text-orange-600 rounded-full flex items-center justify-center mx-auto mb-4">
              <Star size={28} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 mb-2">Specialized Training</h3>
            <p className="text-sm text-slate-600">Learn complex operations and gain access to specialized divisions like HOD or FTO.</p>
          </div>
          <div className="bg-white p-6 rounded-lg shadow-sm border border-slate-200 text-center">
            <div className="w-16 h-16 bg-orange-100 text-orange-600 rounded-full flex items-center justify-center mx-auto mb-4">
              <Shield size={28} />
            </div>
            <h3 className="text-lg font-bold text-slate-900 mb-2">Professional Growth</h3>
            <p className="text-sm text-slate-600">Start as a Junior Operator and work your way up the chain of command to leadership.</p>
          </div>
        </div>

        {/* Process Steps */}
        <div className="bg-white p-8 md:p-12 rounded-xl shadow-sm border border-slate-200 mb-16">
          <h2 className="text-2xl font-bold text-slate-900 mb-8 border-b border-slate-100 pb-4">The Recruitment Process</h2>
          
          <div className="space-y-8">
            <div className="flex gap-4 items-start">
              <div className="w-10 h-10 bg-slate-900 text-white font-bold rounded-full flex items-center justify-center shrink-0">1</div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 mb-1">Join our Discord Server</h3>
                <p className="text-slate-600 text-sm">Click the "Open Application Form" button above. You must be in our Discord to submit an application and communicate with command.</p>
              </div>
            </div>
            <div className="flex gap-4 items-start">
              <div className="w-10 h-10 bg-slate-900 text-white font-bold rounded-full flex items-center justify-center shrink-0">2</div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 mb-1">Submit the Application</h3>
                <p className="text-slate-600 text-sm">Navigate to the application channel and fill out the form. Provide detailed and honest answers.</p>
              </div>
            </div>
            <div className="flex gap-4 items-start">
              <div className="w-10 h-10 bg-slate-900 text-white font-bold rounded-full flex items-center justify-center shrink-0">3</div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 mb-1">Attend an Interview</h3>
                <p className="text-slate-600 text-sm">If your application is accepted, a member of the Field Training Bureau will reach out to schedule an interview.</p>
              </div>
            </div>
            <div className="flex gap-4 items-start">
              <div className="w-10 h-10 bg-orange-500 text-white font-bold rounded-full flex items-center justify-center shrink-0">4</div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 mb-1">Begin Training</h3>
                <p className="text-slate-600 text-sm">Upon passing the interview, you will be given the Probationary Operator role and begin your training journey.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Requirements Callout */}
        <div className="bg-slate-100 border border-slate-300 rounded-lg p-6 flex flex-col sm:flex-row items-center justify-between gap-6">
          <div>
            <h3 className="font-bold text-slate-900 mb-1">Before you apply...</h3>
            <p className="text-sm text-slate-600">Make sure you meet all the requirements listed on the About page (Age 13+, good standing, etc).</p>
          </div>
          <button onClick={() => setCurrentPage('about')} className="shrink-0 text-sm font-bold text-orange-600 hover:underline">
            View Requirements
          </button>
        </div>

      </div>
    </section>
  );

  return (
    <div className="min-h-screen bg-white font-sans text-slate-800 flex flex-col relative">
      
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-lg overflow-hidden flex flex-col">
            <div className="bg-slate-900 px-6 py-4 flex justify-between items-center border-b-4 border-orange-500">
              <h3 className="text-white font-bold text-lg flex items-center gap-2"><Shield size={18}/> File an OOS Complaint</h3>
              <button onClick={() => { setIsModalOpen(false); setSuccessMsg(''); }} className="text-slate-400 hover:text-white"><X size={20}/></button>
            </div>
            <div className="p-6">
              {successMsg ? (
                <div className="text-center py-8">
                  <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-4"><Shield size={32} /></div>
                  <h4 className="text-xl font-bold text-slate-900 mb-2">Complaint Filed</h4>
                  <p className="text-slate-600 text-sm mb-4">{successMsg}</p>
                  <p className="text-xs text-slate-400">OOS has been notified in Discord. Keep this Case ID for your records.</p>
                </div>
              ) : (
                <form onSubmit={handleComplaintSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Your Name (Leave blank for anonymous)</label>
                    <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm focus:outline-orange-500" placeholder="John Doe" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Category</label>
                    <select value={formData.category} onChange={e => setFormData({...formData, category: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm focus:outline-orange-500">
                      <option>Employee Misconduct</option>
                      <option>Abuse of Authority</option>
                      <option>Unprofessional Conduct</option>
                      <option>Policy Violation</option>
                      <option>Operational Issue</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Who or What is this regarding?</label>
                    <input type="text" required value={formData.subject} onChange={e => setFormData({...formData, subject: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm focus:outline-orange-500" placeholder="e.g., Officer Smith" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Detailed Description</label>
                    <textarea required rows={4} value={formData.description} onChange={e => setFormData({...formData, description: e.target.value})} className="w-full border border-slate-300 rounded p-2 text-sm focus:outline-orange-500" placeholder="Please provide as much detail as possible..."></textarea>
                  </div>
                  <button type="submit" disabled={isSubmitting} className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded transition disabled:opacity-50">
                    {isSubmitting ? 'Submitting...' : 'Submit to OOS'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="bg-slate-100 text-slate-600 text-xs px-6 py-2 flex justify-between items-center border-b border-slate-200">
        <div className="flex items-center gap-2"><span>An Official Website of Lakeview City Roleplay</span></div>
        <div className="flex gap-4 font-semibold">
          <a href="#" className="hover:text-orange-600 transition">Employee Portal Login</a>
          <span className="text-slate-300">|</span>
          <a href="#" className="hover:text-orange-600 transition">Contact Us</a>
        </div>
      </div>

      <header className="bg-white sticky top-0 z-50 shadow-sm border-b-2 border-orange-600">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3 cursor-pointer" onClick={() => setCurrentPage('home')}>
            <img src="/logo.png" alt="Lakeview Logo" className="h-12 w-12 rounded-full object-cover" />
            <div className="flex flex-col border-l-2 border-slate-200 pl-3">
              <span className="text-lg font-black text-slate-900 tracking-tight uppercase leading-none">Lakeview DOT</span>
              <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mt-1">Department of Transportation</span>
            </div>
          </div>
          <nav className="hidden lg:flex items-center gap-8 text-sm font-bold text-slate-700 uppercase tracking-wide">
            <button onClick={() => setCurrentPage('home')} className={`${currentPage === 'home' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Home</button>
            <button onClick={() => setCurrentPage('about')} className={`${currentPage === 'about' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>About</button>
            <button onClick={() => setCurrentPage('divisions')} className={`${currentPage === 'divisions' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Divisions</button>
            <button onClick={() => setCurrentPage('roadwork')} className={`${currentPage === 'roadwork' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Roadwork</button>
            <button onClick={() => setCurrentPage('recruitment')} className={`${currentPage === 'recruitment' ? 'text-orange-600 border-b-2 border-orange-600 pb-1' : 'hover:text-orange-600 transition'}`}>Recruitment</button>
            <button onClick={() => setIsModalOpen(true)} className="text-slate-700 hover:text-orange-600 transition uppercase font-bold">File a Complaint</button>
          </nav>
          
          <a 
            href={DISCORD_INVITE_LINK} 
            target="_blank" 
            rel="noopener noreferrer"
            className="bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold uppercase tracking-wide px-6 py-3 rounded-md transition shadow-sm inline-block"
          >
            Apply Now
          </a>
        </div>
      </header>

      {currentPage === 'home' && <HomePage />}
      {currentPage === 'divisions' && <DivisionsPage />}
      {currentPage === 'about' && <AboutPage />}
      {currentPage === 'roadwork' && <RoadworkPage />}
      {currentPage === 'recruitment' && <RecruitmentPage />}

      <footer className="bg-white border-t border-slate-200 py-10 px-6 mt-auto">
        <div className="max-w-7xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
          <div className="md:col-span-6 flex flex-col sm:flex-row gap-5 items-start">
            <img src="/logo.png" alt="Lakeview DOT Seal" className="h-20 w-20 object-cover shrink-0" />
            <div className="space-y-2">
              <h4 className="text-orange-700 font-bold text-lg leading-tight">Lakeview City Department of Transportation</h4>
              <p className="text-sm text-slate-700">Site maintained by Lakeview City Department of Transportation</p>
              <p className="text-sm text-slate-700">Site created by Hypol17 - Current department director.</p>
            </div>
          </div>
          <div className="md:col-span-3">
            <h4 className="text-orange-700 font-bold text-lg mb-3">Quick Links</h4>
            <ul className="space-y-1.5 text-sm text-slate-800">
              <li><a href="#" className="underline decoration-slate-300 underline-offset-4 hover:text-orange-700 transition">Handbook</a></li>
              <li><a href="#" className="underline decoration-slate-300 underline-offset-4 hover:text-orange-700 transition">Policies</a></li>
              <li><a href="#" className="underline decoration-slate-300 underline-offset-4 hover:text-orange-700 transition">Safety Standards</a></li>
            </ul>
          </div>
          <div className="md:col-span-3">
            <h4 className="text-orange-700 font-bold text-lg mb-3">Department of Transportation</h4>
            <p className="text-sm text-slate-700">310 Cline Street, Lakeview City, CA</p>
          </div>
        </div>
      </footer>

    </div>
  );
}