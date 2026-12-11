function seedDefaults(db) {
  // 1. Ranks Hierarchy
  const ranks = [
    { name: 'Probationary', level: 1, roleId: process.env.ROLE_PROBATIONARY || '1479193210113888307', canClockIn: 0, isMgmt: 0, isExec: 0, color: '#64748b', desc: 'Newly accepted operator in probationary period.' },
    { name: 'Junior Operator', level: 2, roleId: process.env.ROLE_JUNIOR_OPERATOR || '1481850852145758382', canClockIn: 1, isMgmt: 0, isExec: 0, color: '#ea580c', desc: 'Entry-level certified DOT operator.' },
    { name: 'Operator', level: 3, roleId: process.env.ROLE_OPERATOR || '1481850725712527501', canClockIn: 1, isMgmt: 0, isExec: 0, color: '#16a34a', desc: 'Standard field operations operator.' },
    { name: 'Senior Operator', level: 4, roleId: process.env.ROLE_SENIOR_OPERATOR || '1481850605751369728', canClockIn: 1, isMgmt: 0, isExec: 0, color: '#2563eb', desc: 'Experienced operator mentoring junior staff.' },
    { name: 'Specialist', level: 5, roleId: process.env.ROLE_SPECIALIST || '1481850400146460814', canClockIn: 1, isMgmt: 0, isExec: 0, color: '#9333ea', desc: 'Specialized operations and equipment operator.' },
    { name: 'Crew Supervisor', level: 6, roleId: process.env.ROLE_CREW || '1481850246916083772', canClockIn: 1, isMgmt: 0, isExec: 0, color: '#0891b2', desc: 'Leads field crews during active shifts.' },
    { name: 'Field Supervisor', level: 7, roleId: process.env.ROLE_FIELD || '1481850116817289216', canClockIn: 1, isMgmt: 0, isExec: 0, color: '#0284c7', desc: 'Supervises divisional field operations.' },
    { name: 'Trial Management', level: 8, roleId: process.env.ROLE_MANAGEMENT || '1532925152206000279', canClockIn: 1, isMgmt: 1, isExec: 0, color: '#d97706', desc: 'Probationary department manager.' },
    { name: 'Management', level: 9, roleId: process.env.ROLE_MANAGEMENT || '1532925152206000279', canClockIn: 1, isMgmt: 1, isExec: 0, color: '#b45309', desc: 'Department management and operations oversight.' },
    { name: 'Executive', level: 10, roleId: process.env.ROLE_EXECUTIVE || '1484290934383448146', canClockIn: 1, isMgmt: 1, isExec: 1, color: '#dc2626', desc: 'Executive command staff.' },
    { name: 'Chief of Operations', level: 11, roleId: process.env.ROLE_EXECUTIVE || '1484290934383448146', canClockIn: 1, isMgmt: 1, isExec: 1, color: '#b91c1c', desc: 'Oversees operational divisions.' },
    { name: 'Deputy Director', level: 12, roleId: process.env.ROLE_EXECUTIVE || '1484290934383448146', canClockIn: 1, isMgmt: 1, isExec: 1, color: '#991b1b', desc: 'Second-in-command of the Department of Transportation.' },
    { name: 'Director', level: 13, roleId: process.env.ROLE_EXECUTIVE || '1484290934383448146', canClockIn: 1, isMgmt: 1, isExec: 1, color: '#7f1d1d', desc: 'Department Director and primary administrator.' }
  ];

  const insertRank = db.prepare(`
    INSERT OR IGNORE INTO rank_definitions (name, level, discord_role_id, can_clock_in, is_management, is_executive, description, color)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const r of ranks) {
    insertRank.run(r.name, r.level, r.roleId, r.canClockIn, r.isMgmt, r.isExec, r.desc, r.color);
  }

  // 2. Divisions (HOD, FTO, OOS, COD, DCC, CCD)
  const divisions = [
    {
      code: 'HOD',
      name: 'Heavy Operations Division',
      description: 'Focuses on department leadership, complex heavy machinery deployments, and high-capacity operations.',
      leadership: 'Department Leadership & Division Command',
      logo: '/hod.png',
      config: JSON.stringify({
        requireSupervisorApproval: false,
        customFields: ['Heavy Equipment Unit', 'Operational Zone'],
        proceduresNote: 'Configurable by HOD Leadership and Executive Command.'
      })
    },
    {
      code: 'OOS',
      name: 'Office of Standards',
      description: 'Handles internal investigations, employee complaints, staff accountability, evidence management, and disciplinary reviews.',
      leadership: 'OOS Lead Agent & Director Oversight',
      logo: '/oos.png',
      config: JSON.stringify({
        separateDiscordStructure: true,
        requiresSecondaryReview: true,
        severeActionsRequireLeadAgent: true,
        customFields: ['Case Priority', 'Confidentiality Level'],
        proceduresNote: 'Strict two-stage / three-stage approval chain enforced.'
      })
    },
    {
      code: 'FTO',
      name: 'Field Training Officers',
      description: 'Manages trainee onboarding, training sessions, field evaluations, certifications, and pass/fail progression.',
      leadership: 'Field Training Command',
      logo: '/ftb.png',
      config: JSON.stringify({
        requiredTrainingSessions: 3,
        passingScore: 75,
        customFields: ['Training Phase', 'Evaluation Rubric'],
        proceduresNote: 'Manages trainee progression from Probationary to certified Operator.'
      })
    },
    {
      code: 'CCD',
      name: 'Community Coordination Division',
      description: 'Coordinates mass shifts, public outreach, newsletters, and cross-department communications.',
      leadership: 'CCD Command (Configurable)',
      logo: '/ccd.png',
      config: JSON.stringify({
        customForms: [
          { id: 'ccd_event', name: 'Community Shift / Event Log', fields: ['Event Title', 'Location', 'Expected Attendance', 'Notes'] }
        ],
        allowedProcedures: 'Configurable by department leadership.',
        permissionsNote: 'Division leads can configure procedures and custom forms in System Config.'
      })
    },
    {
      code: 'COD',
      name: 'Construction Operations Division',
      description: 'Maintains city roadways, manages work-zone safety, and executes scheduled construction projects.',
      leadership: 'COD Command (Configurable)',
      logo: '/cod.png',
      config: JSON.stringify({
        customForms: [
          { id: 'cod_inspection', name: 'Work Zone Safety Inspection', fields: ['Zone Location', 'Signage Verified', 'Barriers Placed', 'Inspector Notes'] }
        ],
        allowedProcedures: 'Configurable by department leadership.',
        permissionsNote: 'Division leads can configure procedures and custom forms in System Config.'
      })
    },
    {
      code: 'DCC',
      name: 'DOT Communications Center',
      description: 'Coordinates department communications, dispatch, and operational information flow.',
      leadership: 'Communications Center Leadership',
      logo: null,
      config: JSON.stringify({
        proceduresNote: 'Communications Center membership and leadership are independently assigned.'
      })
    }
  ];

  const insertDiv = db.prepare(`
    INSERT OR IGNORE INTO divisions (code, name, description, leadership_text, logo_path, config_json)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const d of divisions) {
    insertDiv.run(d.code, d.name, d.description, d.leadership, d.logo, d.config);
  }

  // 3. Discord Role Mappings (aligned with existing name/role_id columns)
  const roleMappings = [
    { name: 'Junior Operator', id: process.env.ROLE_JUNIOR_OPERATOR || '1481850852145758382', level: 2, cat: 'rank', desc: 'Junior Operator rank role' },
    { name: 'Operator', id: process.env.ROLE_OPERATOR || '1481850725712527501', level: 3, cat: 'rank', desc: 'Operator rank role' },
    { name: 'Senior Operator', id: process.env.ROLE_SENIOR_OPERATOR || '1481850605751369728', level: 4, cat: 'rank', desc: 'Senior Operator rank role' },
    { name: 'Specialist', id: process.env.ROLE_SPECIALIST || '1481850400146460814', level: 5, cat: 'rank', desc: 'Specialist rank role' },
    { name: 'Crew', id: process.env.ROLE_CREW || '1481850246916083772', level: 6, cat: 'rank', desc: 'Crew Supervisor rank role' },
    { name: 'Field', id: process.env.ROLE_FIELD || '1481850116817289216', level: 7, cat: 'rank', desc: 'Field Supervisor rank role' },
    { name: 'Management', id: process.env.ROLE_MANAGEMENT || '1532925152206000279', level: 9, cat: 'rank', desc: 'Management rank role' },
    { name: 'Executive', id: process.env.ROLE_EXECUTIVE || '1484290934383448146', level: 10, cat: 'rank', desc: 'Executive rank role' },
    { name: 'On Duty', id: process.env.ROLE_ON_DUTY || '1492308716689686698', level: 0, cat: 'status', desc: 'Active On-Duty role' },
    { name: 'Probationary', id: process.env.ROLE_PROBATIONARY || '1479193210113888307', level: 1, cat: 'rank', desc: 'Probationary rank role' },
    { name: 'LOA', id: process.env.ROLE_LOA || '570254808804753429', level: 0, cat: 'status', desc: 'Leave of Absence role' },
    { name: 'OOS', id: process.env.OOS_ROLE_ID || '1511605460266913833', level: 0, cat: 'division', desc: 'OOS division/investigator role' },
    { name: 'FTO', id: process.env.ROLE_FTO || '', level: 0, cat: 'division', desc: 'Field Training Bureau role' },
    { name: 'HOD', id: process.env.ROLE_HOD || '', level: 0, cat: 'division', desc: 'Heavy Operations Division role' },
    { name: 'COD', id: process.env.ROLE_COD || '', level: 0, cat: 'division', desc: 'Construction Operations Division role' },
    { name: 'DCC', id: process.env.ROLE_DCC || '', level: 0, cat: 'division', desc: 'DOT Communications Center role' },
    { name: 'CCD', id: process.env.ROLE_CCD || '', level: 0, cat: 'division', desc: 'Community Coordination Division role' }
  ];

  const insertRoleMap = db.prepare(`
    INSERT OR IGNORE INTO discord_role_mappings (name, role_id, category, rank_level, description)
    VALUES (?, ?, ?, ?, ?)
  `);
  const fillMissingRoleMap = db.prepare(`
    UPDATE discord_role_mappings
    SET role_id = ?
    WHERE name = ? AND (role_id IS NULL OR role_id = '') AND ? != ''
  `);
  for (const rm of roleMappings) {
    insertRoleMap.run(rm.name, rm.id, rm.cat, rm.level, rm.desc);
    fillMissingRoleMap.run(rm.id, rm.name, rm.id);
  }
  db.prepare(`UPDATE discord_role_mappings SET category = 'status' WHERE name IN ('On Duty', 'LOA')`).run();
  db.prepare(`UPDATE discord_role_mappings SET category = 'division' WHERE name IN ('OOS', 'FTO', 'HOD', 'COD', 'DCC', 'CCD')`).run();

  // 4. Discord Channel Mappings
  const channelMappings = [
    { name: 'CHANNEL_ANNOUNCEMENTS', id: process.env.CHANNEL_ANNOUNCEMENTS || '', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'Public department announcements channel' },
    { name: 'CHANNEL_LOA', id: process.env.CHANNEL_LOA || '1493397185952485498', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'LOA requests and approvals channel' },
    { name: 'CHANNEL_ROADWORK', id: process.env.CHANNEL_ROADWORK || '', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'Approved roadwork broadcasts channel' },
    { name: 'CHANNEL_APPLICATIONS', id: process.env.CHANNEL_APPLICATIONS || '', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'New recruitment application notifications' },
    { name: 'CHANNEL_CLOCK_LOGS', id: process.env.CHANNEL_CLOCK_LOGS || '', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'Clock-in / clock-out logs channel' },
    { name: 'CHANNEL_MANAGEMENT', id: process.env.CHANNEL_MANAGEMENT || '', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'Management promotions & transfers alerts' },
    { name: 'CHANNEL_FTO_LOGS', id: process.env.CHANNEL_FTO_LOGS || '', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'FTO evaluations and certifications channel' },
    { name: 'CHANNEL_AUDIT', id: process.env.CHANNEL_AUDIT || '', guild: process.env.DISCORD_GUILD_ID || '1477638526026780706', desc: 'Executive audit and error alerts channel' },
    { name: 'OOS_FORUM_CHANNEL_ID', id: process.env.OOS_FORUM_CHANNEL_ID || '1511605461172879422', guild: process.env.OOS_GUILD_ID || '1511605460266913832', desc: 'OOS separate server forum channel' },
    { name: 'OOS_LOG_CHANNEL_ID', id: process.env.OOS_LOG_CHANNEL_ID || '1511605461172879423', guild: process.env.OOS_GUILD_ID || '1511605460266913832', desc: 'OOS audit log channel' }
  ];

  const insertChanMap = db.prepare(`
    INSERT OR IGNORE INTO discord_channel_mappings (name, channel_id, guild_id, description)
    VALUES (?, ?, ?, ?)
  `);
  const fillMissingChannelMap = db.prepare(`
    UPDATE discord_channel_mappings
    SET channel_id = ?
    WHERE name = ? AND (channel_id IS NULL OR channel_id = '') AND ? != ''
  `);
  for (const ch of channelMappings) {
    insertChanMap.run(ch.name, ch.id, ch.guild, ch.desc);
    fillMissingChannelMap.run(ch.id, ch.name, ch.id);
  }

  // 5. System Settings (preserving existing 8 keys, adding missing extended configs)
  const settings = [
    { key: 'discord_guild_id', value: process.env.DISCORD_GUILD_ID || '1477638526026780706', category: 'discord', desc: 'Primary Lakeview DOT Discord Server ID' },
    { key: 'oos_guild_id', value: process.env.OOS_GUILD_ID || '1511605460266913832', category: 'discord', desc: 'Separate OOS Discord Server ID' },
    {
      key: 'clock_in_eligibility',
      value: JSON.stringify({
        allowedRanks: ['Junior Operator', 'Operator', 'Senior Operator', 'Specialist', 'Crew Supervisor', 'Field Supervisor', 'Trial Management', 'Management', 'Executive', 'Chief of Operations', 'Deputy Director', 'Director'],
        allowedDivisions: ['HOD', 'OOS', 'FTO', 'CCD', 'COD', 'DCC'],
        allowTrainees: false,
        blockOnLoa: true,
        blockSuspended: true,
        requireCertification: false,
        requiredCertificationName: '',
        requireApprovedAssignment: false,
        abandonedSessionMaxHours: 12
      }),
      category: 'attendance',
      desc: 'Configurable clock-in eligibility & abandoned session policy'
    },
    {
      key: 'disciplinary_settings',
      value: JSON.stringify({
        availableActions: ['Verbal Warning', 'Written Warning', 'Strike', 'Suspension', 'Demotion', 'Termination', 'Blacklist'],
        severeActions: ['Blacklist', 'Termination', 'Demotion', 'Suspension'],
        requireSecondaryReview: true,
        requireLeadAgentForSevere: true,
        preventSelfApproval: true
      }),
      category: 'oos',
      desc: 'Disciplinary actions and multi-stage approval rules'
    },
    {
      key: 'roadwork_categories',
      value: JSON.stringify(['Road Closure', 'Lane Restriction', 'Bridge / Utility Repair', 'Emergency Hazard', 'Paving & Resurfacing', 'Traffic Signal Maintenance']),
      category: 'roadwork',
      desc: 'Allowed roadwork request categories'
    },
    {
      key: 'notification_settings',
      value: JSON.stringify({
        notifyOnClockIn: false,
        notifyOnPromotion: true,
        notifyOnLoa: true,
        notifyOnApplication: true,
        notifyOnRoadwork: true,
        notifyOnOos: true,
        notifyOnAssignment: true
      }),
      category: 'notifications',
      desc: 'Notification broadcast rules to prevent channel spam'
    },
    {
      key: 'command_permissions',
      value: JSON.stringify({
        management: ['Field Supervisor', 'Trial Management', 'Management', 'Executive', 'Chief of Operations', 'Deputy Director', 'Director'],
        executive: ['Executive', 'Chief of Operations', 'Deputy Director', 'Director'],
        oos: ['OOS', 'Deputy Director', 'Director'],
        fto: ['FTO', 'Management', 'Executive', 'Deputy Director', 'Director']
      }),
      category: 'security',
      desc: 'Configurable role permissions for Discord & Web actions'
    }
  ];

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value, category, description)
    VALUES (?, ?, ?, ?)
  `);
  for (const s of settings) {
    insertSetting.run(s.key, s.value, s.category, s.desc);
  }

  // 5b. Default website content (CMS seed for public portal text)
  const websiteContent = [
    { key: 'home.hero.title', value: 'Lakeview Department of Transportation', type: 'text', section: 'home', desc: 'Home page hero title' },
    { key: 'home.hero.badge', value: 'Lakeview City Roleplay • Official Operations Portal', type: 'text', section: 'home', desc: 'Home page hero badge' },
    { key: 'home.hero.subtitle', value: 'Centralized operations portal for roadway maintenance, traffic incident response, Field Training Bureau operations, fleet coordination, and public safety across Lakeview City.', type: 'text', section: 'home', desc: 'Home page hero subtitle' },
    { key: 'about.director_message', value: '"Welcome to the Lakeview City Department of Transportation. Our mission is to maintain safe, reliable infrastructure, respond professionally to incidents, and support our operators with clear standards and modern operational tooling."', type: 'text', section: 'about', desc: 'About page director message' },
    { key: 'about.director_name', value: 'hypol17', type: 'text', section: 'about', desc: 'About page director name' },
    { key: 'leadership.director', value: 'hypol17', type: 'text', section: 'leadership', desc: 'Leadership: Director name' },
    { key: 'leadership.trial_manager', value: 'Liam', type: 'text', section: 'leadership', desc: 'Leadership: Trial Manager name' },
    { key: 'leadership.field_supervisor', value: 'Maxx', type: 'text', section: 'leadership', desc: 'Leadership: Field Supervisory name' }
  ];

  const insertContent = db.prepare(`
    INSERT OR IGNORE INTO website_content (content_key, content_value, content_type, section)
    VALUES (?, ?, ?, ?)
  `);
  for (const c of websiteContent) {
    insertContent.run(c.key, c.value, c.type, c.section);
  }

  // 6. Application Categories
  const appCategories = [
    {
      code: 'DOT_OPERATOR',
      name: 'Department Operator Application',
      description: 'Standard recruitment application to join Lakeview DOT as a Probationary Operator.',
      rank: 'Probationary',
      division: 'HOD',
      fields: JSON.stringify([
        { key: 'robloxUsername', label: 'Roblox Username', type: 'text', required: true },
        { key: 'timezone', label: 'Timezone & Availability', type: 'text', required: true },
        { key: 'experience', label: 'Prior DOT or Roleplay Experience', type: 'textarea', required: true },
        { key: 'whyJoin', label: 'Why do you want to join Lakeview DOT?', type: 'textarea', required: true },
        { key: 'scenario', label: 'How would you safely manage a multi-lane highway accident?', type: 'textarea', required: true }
      ])
    },
    {
      code: 'FTO_PROGRAM',
      name: 'Field Training Officer (FTO) Application',
      description: 'Apply to become a certified Field Training Officer or request specialized training.',
      rank: 'Operator',
      division: 'FTO',
      fields: JSON.stringify([
        { key: 'currentCallsign', label: 'Current Callsign / Employee ID', type: 'text', required: true },
        { key: 'teachingExp', label: 'Training or Mentorship Experience', type: 'textarea', required: true },
        { key: 'availability', label: 'Weekly Training Availability', type: 'text', required: true }
      ])
    },
    {
      code: 'DIVISION_TRANSFER',
      name: 'Division Transfer Application',
      description: 'Request assignment or transfer to HOD, OOS, FTO, CCD, or COD.',
      rank: 'Junior Operator',
      division: 'COD',
      fields: JSON.stringify([
        { key: 'targetDivision', label: 'Requested Division (HOD/OOS/FTO/CCD/COD)', type: 'text', required: true },
        { key: 'reason', label: 'Reason for Transfer Request', type: 'textarea', required: true }
      ])
    }
  ];

  const insertAppCat = db.prepare(`
    INSERT OR IGNORE INTO application_categories (code, name, description, fields_json, auto_assign_rank, auto_assign_division)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const c of appCategories) {
    insertAppCat.run(c.code, c.name, c.description, c.fields, c.rank, c.division);
  }

  // 7. Certification Definitions
  const certs = [
    { code: 'CERT-BTC', name: 'Basic Traffic Control', desc: 'Safe traffic redirection, cones, and flare deployment.', div: 'HOD', req: 0 },
    { code: 'CERT-TOW', name: 'Heavy Tow & Recovery', desc: 'Authorized operation of heavy flatbed and rotator tow trucks.', div: 'HOD', req: 0 },
    { code: 'CERT-WZS', name: 'Work Zone Safety', desc: 'COD road construction barrier and lane closure standards.', div: 'COD', req: 0 },
    { code: 'CERT-FTO', name: 'Field Training Instructor', desc: 'Certified to instruct, evaluate, and sign off trainees.', div: 'FTO', req: 0 },
    { code: 'CERT-OOS', name: 'OOS Investigator', desc: 'Authorized to handle internal investigations and restricted evidence.', div: 'OOS', req: 0 }
  ];

  const insertCert = db.prepare(`
    INSERT OR IGNORE INTO certification_definitions (code, name, description, division_code, is_required_for_duty)
    VALUES (?, ?, ?, ?, ?)
  `);
  for (const ct of certs) {
    insertCert.run(ct.code, ct.name, ct.desc, ct.div, ct.req);
  }

  // 8. Extended Website CMS Content Keys (Navy/Gold LKDOT Branding)
  const extraContent = [
    { key: 'home.hero.tagline', value: 'Keeping Lakeview Moving', type: 'text', section: 'home' },
    { key: 'home.mission', value: 'To keep Lakeview City roadways safe, accessible, and properly maintained through disciplined traffic management, rapid roadside recovery, and transparent public service.', type: 'text', section: 'home' },
    { key: 'about.vision', value: 'A modern municipal transportation department powered by well-trained operators, proactive infrastructure planning, and accountable leadership.', type: 'text', section: 'about' },
    { key: 'about.values', value: 'Safety First • Professionalism • Accountability • Teamwork • Public Service', type: 'text', section: 'about' },
    { key: 'about.history', value: 'Established to serve Lakeview City Roleplay, LKDOT coordinates roadway operations, heavy recovery, field training, and citywide construction.', type: 'text', section: 'about' },
    { key: 'contact.info', value: 'Reach Department Command through the official Lakeview DOT Discord server or submit a support ticket directly in Discord.', type: 'text', section: 'contact' },
    { key: 'handbook.title', value: 'Employee Handbook', type: 'text', section: 'handbook', desc: 'Handbook page title' },
    { key: 'handbook.mission', value: 'The Lakeview City Department of Transportation is dedicated to maintaining safe, reliable infrastructure, responding professionally to traffic incidents, and supporting our operators with clear standards and modern operational tooling.', type: 'text', section: 'handbook', desc: 'Handbook mission statement' },
    { key: 'handbook.expected_conduct', value: 'All operators are expected to: (1) Follow the chain of command. (2) Treat colleagues and the public with respect. (3) Maintain accurate logs and reports. (4) Respond promptly to dispatches and assignments. (5) Report misconduct through proper OOS channels.', type: 'text', section: 'handbook', desc: 'Expected conduct standards' },
    { key: 'handbook.training', value: 'All new operators must complete the Field Training Bureau (FTO) program. Training covers radio procedures, traffic control, equipment operation, and incident reporting. Certification is required before independent field duties.', type: 'text', section: 'handbook', desc: 'Training requirements' },
    { key: 'handbook.leave', value: 'Leave of Absence (LOA) requests must be submitted through the Employee Portal at least 7 days in advance for planned leave. Emergency leave requires immediate notification to your division supervisor.', type: 'text', section: 'handbook', desc: 'Leave policy' },
    { key: 'footer.text', value: 'Lakeview City Department of Transportation — Official Department Portal • Keeping Lakeview Moving', type: 'text', section: 'footer' }
  ];
  for (const ec of extraContent) {
    insertContent.run(ec.key, ec.value, ec.type, ec.section);
  }

  // 9. Ticket Categories (8 configurable categories per Section 25.1)
  const ticketCats = [
    { code: 'general', name: 'General Support', desc: 'General questions and operator assistance from Supervisory staff.', btn: 'dot_general_btn', color: '#1e3a5f', pri: 'Normal', oos: 0, order: 1 },
    { code: 'management', name: 'Management Support', desc: 'Management-level inquiries, staffing, and department operations.', btn: 'dot_mgmt_btn', color: '#b45309', pri: 'Normal', oos: 0, order: 2 },
    { code: 'personnel', name: 'Personnel Support', desc: 'Rank, division transfers, callsign, and employment record assistance.', btn: 'dot_personnel_btn', color: '#2563eb', pri: 'Normal', oos: 0, order: 3 },
    { code: 'training', name: 'Training Support', desc: 'Field Training Bureau scheduling, ride-alongs, and certifications.', btn: 'dot_training_btn', color: '#0891b2', pri: 'Normal', oos: 0, order: 4 },
    { code: 'recruitment', name: 'Recruitment Support', desc: 'Application questions, interview scheduling, and onboarding.', btn: 'dot_recruitment_btn', color: '#16a34a', pri: 'Normal', oos: 0, order: 5 },
    { code: 'website', name: 'Website Support', desc: 'Portal login, Discord linking, and website bug reports.', btn: 'dot_website_btn', color: '#475569', pri: 'Normal', oos: 0, order: 6 },
    { code: 'technical', name: 'Technical Support', desc: 'Bot commands, voice TTS, or system technical incidents.', btn: 'dot_technical_btn', color: '#d97706', pri: 'High', oos: 0, order: 7 },
    { code: 'oos', name: 'OOS Support', desc: 'Confidential Office of Standards inquiries (restricted to authorized personnel).', btn: 'dot_oos_btn', color: '#7c3aed', pri: 'High', oos: 1, order: 8 }
  ];
  const standardFields = JSON.stringify([
    { id: 'roblox_user', label: 'Roblox Username', required: true },
    { id: 'roblox_id', label: 'Roblox ID / Profile Link', required: true },
    { id: 'dot_badge', label: 'DOT Badge / CDL Number', required: true },
    { id: 'issue_desc', label: 'Issue Description', required: true }
  ]);
  const insertTicketCat = db.prepare(`
    INSERT OR IGNORE INTO ticket_categories (code, name, description, button_id, embed_color, default_priority, form_fields_json, restricted_to_oos, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const tc of ticketCats) {
    insertTicketCat.run(tc.code, tc.name, tc.desc, tc.btn, tc.color, tc.pri, standardFields, tc.oos, tc.order);
  }

  // 10. Automation Engine Jobs (Section 26)
  const autoJobs = [
    { key: 'welcome_onboarding', name: 'Member Welcome Automation', cat: 'welcome', desc: 'Welcomes new Discord members and logs onboarding events.', interval: 0 },
    { key: 'leave_notices', name: 'Member Leave Notifications', cat: 'leave', desc: 'Posts departure logs to configured Discord leave channel.', interval: 0 },
    { key: 'announcement_sync', name: 'Announcement & Voice Broadcast Sync', cat: 'announcements', desc: 'Dispatches published announcements to Discord & voice queue.', interval: 5 },
    { key: 'training_reminders', name: 'Training Session Reminders', cat: 'training', desc: 'Sends reminders for upcoming FTO sessions and schedules.', interval: 30 },
    { key: 'ticket_stale_check', name: 'Stale Ticket Inactivity Monitor', cat: 'tickets', desc: 'Detects unanswered open tickets and notifies staff.', interval: 60 },
    { key: 'sync_retry_queue', name: 'Discord Sync Retry Processor', cat: 'sync', desc: 'Retries failed website-to-bot synchronization tasks.', interval: 1 },
    { key: 'voice_announcements_scheduler', name: 'Automated Voice Announcement Scheduler', cat: 'voice', desc: 'Triggers scheduled TTS briefings into configured voice channel.', interval: 5 }
  ];
  const insertJob = db.prepare(`
    INSERT OR IGNORE INTO automation_jobs (job_key, name, category, description, enabled, interval_minutes, last_status)
    VALUES (?, ?, ?, ?, 1, ?, 'idle')
  `);
  for (const j of autoJobs) {
    insertJob.run(j.key, j.name, j.cat, j.desc, j.interval);
  }

  // 11. Granular Permissions Registry (Section 9)
  const perms = [
    ['oos.access', 'OOS', 'Access internal OOS Vault workspace'],
    ['oos.executive.override', 'OOS', 'Executive oversight override without ordinary OOS membership'],
    ['oos.investigations.view', 'OOS', 'View OOS investigation cases'],
    ['oos.investigations.create', 'OOS', 'Create OOS investigation cases'],
    ['oos.investigations.edit', 'OOS', 'Update OOS investigation cases'],
    ['oos.investigations.assign', 'OOS', 'Assign OOS investigators to cases'],
    ['oos.evidence.view', 'OOS', 'View forensic evidence metadata'],
    ['oos.evidence.upload', 'OOS', 'Upload forensic evidence files'],
    ['oos.evidence.download', 'OOS', 'Download restricted forensic evidence files'],
    ['oos.personnel.view', 'OOS', 'View internal OOS personnel records'],
    ['oos.personnel.edit', 'OOS', 'Edit OOS personnel notes & assessments'],
    ['oos.training.view', 'OOS', 'View OOS training and simulations'],
    ['oos.training.manage', 'OOS', 'Manage OOS training scenarios and evaluations'],
    ['oos.operations.view', 'OOS', 'View OOS operations tasks & reports'],
    ['oos.operations.manage', 'OOS', 'Manage OOS operations tasks & reports'],
    ['oos.communications.view', 'OOS', 'View OOS internal communications'],
    ['oos.communications.manage', 'OOS', 'Publish OOS internal communications'],
    ['oos.executive.view', 'OOS', 'View Executive Oversight console'],
    ['oos.executive.manage', 'OOS', 'Perform Executive Oversight actions'],
    ['website.cms.view', 'CMS', 'View Executive Website CMS drafts & revisions'],
    ['website.cms.edit', 'CMS', 'Edit, publish, and restore Website CMS content'],
    ['personnel.manage', 'Management', 'Create and edit department personnel records'],
    ['personnel.promote', 'Management', 'Promote or demote personnel ranks'],
    ['personnel.transfer', 'Management', 'Transfer personnel between divisions'],
    ['training.manage', 'Training', 'Manage FTO trainees, sessions, and certifications'],
    ['announcements.manage', 'Communications', 'Create, edit, publish, and sync announcements'],
    ['applications.review', 'Management', 'Review and decide recruitment applications'],
    ['system.configure', 'Executive', 'Configure Discord IDs, bot settings, and policies'],
    ['audit.view', 'Executive', 'View immutable system audit logs']
  ];
  const insertPerm = db.prepare(`INSERT OR IGNORE INTO permission_definitions (perm_key, category, description) VALUES (?, ?, ?)`);
  for (const [k, c, d] of perms) {
    insertPerm.run(k, c, d);
  }

  // 12. Leadership Cards, FAQs & Public Resources (CMS-managed)
  const leadership = [
    { id: 'LDR-DIR', name: 'hypol17', pos: 'Director', div: 'HOD', tier: 'Executive', handle: 'hypol17', bio: 'Department Director and primary administrator of the Lakeview City Department of Transportation.', order: 1 },
    { id: 'LDR-TRM', name: 'Liam', pos: 'Trial Manager', div: 'HOD', tier: 'Management', handle: 'Liam', bio: 'Assists with departmental operations, personnel oversight, and recruitment.', order: 2 },
    { id: 'LDR-FSV', name: 'Maxx', pos: 'Field Supervisory', div: 'HOD', tier: 'Supervisory', handle: 'Maxx', bio: 'Coordinates field operations, division readiness, and on-duty supervision.', order: 3 }
  ];
  const insertLeader = db.prepare(`
    INSERT OR IGNORE INTO leadership_cards (card_id, name, position, division_code, tier, discord_handle, bio, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const l of leadership) {
    insertLeader.run(l.id, l.name, l.pos, l.div, l.tier, l.handle, l.bio, l.order);
  }

  const faqs = [
    { id: 'FAQ-1', q: 'How do I join Lakeview City Department of Transportation?', a: 'Visit the Recruitment page to submit an application or join our Discord server to check open Cadet orientations.', cat: 'Recruitment', order: 1 },
    { id: 'FAQ-2', q: 'How do I clock in for a shift?', a: 'Once your account is active and eligible, you can clock in via the Employee Portal or using /clockin in Discord.', cat: 'Operations', order: 2 },
    { id: 'FAQ-3', q: 'How do I file a complaint or report an issue?', a: 'Use the File / Track Complaint button on the public portal or open a support ticket in Discord.', cat: 'Standards', order: 3 },
    { id: 'FAQ-4', q: 'How do divisions work in LKDOT?', a: 'LKDOT operates specialized divisions including HOD, FTO, COD, CCD, and the confidential Office of Standards (OOS).', cat: 'Divisions', order: 4 }
  ];
  const insertFaq = db.prepare(`INSERT OR IGNORE INTO faq_items (faq_id, question, answer, category, sort_order) VALUES (?, ?, ?, ?, ?)`);
  for (const f of faqs) {
    insertFaq.run(f.id, f.q, f.a, f.cat, f.order);
  }

  const resources = [
    { id: 'RES-HANDBOOK', title: 'LKDOT Standard Operating Handbook', cat: 'Handbook', desc: 'Core roadway safety, uniform, radio etiquette, and tow response standards.', content: '1. Always deploy warning cones and hazard beacons before exiting your unit on active roadways.\n2. Maintain professional communications on all dispatch frequencies.\n3. Follow Field Training Officer instructions during probationary ride-alongs.' },
    { id: 'RES-RULES', title: 'Department Rules & Code of Conduct', cat: 'Rules & Regulations', desc: 'Professional conduct, chain of command, and attendance policy expectations.', content: 'All LKDOT personnel must uphold public trust, maintain accurate duty logs, and respect the supervisory chain of command.' },
    { id: 'RES-TRAINING', title: 'Field Training Bureau Guide', cat: 'Training Information', desc: 'Overview of Probationary Cadet onboarding, orientation, and Junior Operator promotion path.', content: 'Cadets complete orientation, pass safety evaluations, and finish supervised ride-alongs before promotion to Junior Operator.' }
  ];
  const insertRes = db.prepare(`INSERT OR IGNORE INTO public_resources (resource_id, title, category, description, content) VALUES (?, ?, ?, ?, ?)`);
  for (const r of resources) {
    insertRes.run(r.id, r.title, r.cat, r.desc, r.content);
  }
}

module.exports = { seedDefaults };
