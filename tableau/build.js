// Generates "Onboarding Intelligence.twb": four text-file data sources (the fake onboarding tables),
// four 1-mark feed sheets so the extension can see those data sources, and one 1260 × 990 dashboard
// holding the dashboard extension (GitHub Pages) above a 10 px feed strip. No npm dependencies.
// Usage: node build.js            -> absolute data paths (open in Desktop from this machine)
//        node build.js --package  -> Data/onboarding paths (for zip into .twbx)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const PKG = process.argv.includes('--package');
const DATA_DIR = path.resolve(__dirname, '..', 'data').replace(/\\/g, '/');
const DIR = PKG ? 'Data/onboarding' : DATA_DIR;
const EXT = {
  id: 'com.kishorerabhinav.onboardingintelligence', version: '1.0.0',
  url: 'https://kishorerabhinav.github.io/onboarding-intelligence-extension/index.html',
  name: 'Onboarding intelligence', author: 'Abhinav KR', email: 'author@skillops.local', org: 'SkillOps',
  site: 'https://kishorerabhinav.github.io/onboarding-intelligence-extension/',
  desc: 'Customer onboarding intelligence for ABC LLC (fake data): KPIs, stage flow, delayed-account table and account investigation, read live from the workbook&apos;s four onboarding tables.'
};
const W = 1260, H = 990, EXT_H = 987;   // proportions only; the dashboard is Automatic
const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/'/g, '&apos;').replace(/"/g, '&quot;');
const guid = () => '{' + crypto.randomUUID().toUpperCase() + '}';

const TABLES = [
  {file: 'onboarding_accounts.csv', caption: 'Onboarding accounts', sheet: 'Feed · accounts', countCol: 'Account ID'},
  {file: 'onboarding_stages.csv', caption: 'Onboarding stages', sheet: 'Feed · stages', countCol: 'Account ID'},
  {file: 'onboarding_activities.csv', caption: 'Onboarding activities', sheet: 'Feed · activities', countCol: 'Account ID'},
  {file: 'arr_bridge.csv', caption: 'ARR bridge', sheet: 'Feed · ARR bridge', countCol: 'Month'}
];

// infer column types from the CSV (date, integer, real, string)
function columns(file){
  const lines = fs.readFileSync(path.join(DATA_DIR, file), 'utf8').split(/\r?\n/).filter(Boolean);
  const split = l => { const out = []; let f = '', q = false; for (const c of l) { if (q) { if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ',') { out.push(f); f = ''; } else f += c; } out.push(f); return out; };
  const head = split(lines[0]), rows = lines.slice(1).map(split);
  return head.map((name, i) => {
    const vals = rows.map(r => r[i]).filter(v => v !== '' && v != null);
    const type = vals.every(v => /^\d{4}-\d{2}-\d{2}$/.test(v)) && vals.length ? 'date'
      : vals.every(v => /^-?\d+$/.test(v)) && vals.length ? 'integer'
      : vals.every(v => /^-?\d+(\.\d+)?$/.test(v)) && vals.length ? 'real' : 'string';
    return {name, type, ord: i};
  });
}
const REMOTE = {string: 129, integer: 20, real: 5, date: 133};
const isMeasure = c => (c.type === 'integer' || c.type === 'real') && !/Index|Order|Done|Blocked|Stage$/.test(c.name);

function datasource(t, i){
  const cols = columns(t.file), key = t.file.replace('.csv', ''), ds = `federated.${key}`;
  t.ds = ds; t.cols = cols;
  return `<datasource caption='${x(t.caption)}' inline='true' name='${ds}' version='18.1'>
<connection class='federated'>
<named-connections><named-connection caption='${key}' name='textscan.${key}'>
<connection class='textscan' directory='${x(DIR)}' filename='${t.file}' password='' server='' />
</named-connection></named-connections>
<relation connection='textscan.${key}' name='${t.file}' table='[${key}#csv]' type='table'>
<columns character-set='UTF-8' header='yes' locale='en_US' separator=','>
${cols.map(c => `<column datatype='${c.type}' name='${x(c.name)}' ordinal='${c.ord}' />`).join('\n')}
</columns>
</relation>
<metadata-records>
${cols.map(c => `<metadata-record class='column'><remote-name>${x(c.name)}</remote-name><remote-type>${REMOTE[c.type]}</remote-type><local-name>[${x(c.name)}]</local-name><parent-name>[${t.file}]</parent-name><remote-alias>${x(c.name)}</remote-alias><ordinal>${c.ord}</ordinal><local-type>${c.type}</local-type><aggregation>${isMeasure(c) ? 'Sum' : 'Count'}</aggregation><contains-null>true</contains-null></metadata-record>`).join('\n')}
</metadata-records>
</connection>
<aliases enabled='yes' />
${cols.map(c => `<column datatype='${c.type}' name='[${x(c.name)}]' role='${isMeasure(c) ? 'measure' : 'dimension'}' type='${isMeasure(c) ? 'quantitative' : c.type === 'date' ? 'ordinal' : 'nominal'}' />`).join('\n')}
</datasource>`;
}

function feedSheet(t){
  const c = t.cols.find(c => c.name === t.countCol), inst = `[cnt:${x(c.name)}:qk]`;
  return `<worksheet name='${x(t.sheet)}'>
<table><view>
<datasources><datasource caption='${x(t.caption)}' name='${t.ds}' /></datasources>
<datasource-dependencies datasource='${t.ds}'>
<column datatype='${c.type}' name='[${x(c.name)}]' role='dimension' type='${c.type === 'date' ? 'ordinal' : 'nominal'}' />
<column-instance column='[${x(c.name)}]' derivation='Count' name='${inst}' pivot='key' type='quantitative' />
</datasource-dependencies>
<aggregation value='true' />
</view>
<style><style-rule element='table'><format attr='background-color' value='#F6F7F9' /></style-rule></style>
<panes><pane selection-relaxation-option='selection-relaxation-allow'>
<view><breakdown value='auto' /></view>
<mark class='Circle' />
<encodings><lod column='[${t.ds}].${inst}' /></encodings>
<style><style-rule element='mark'><format attr='mark-labels-show' value='false' /><format attr='mark-color' value='#F6F7F9' /><format attr='mark-transparency' value='0' /><format attr='size' value='0.1' /></style-rule></style>
</pane></panes>
<rows></rows><cols></cols>
</table>
<simple-id uuid='${guid()}' />
</worksheet>`;
}

const zs = `<zone-style><format attr='border-color' value='#000000' /><format attr='border-style' value='none' /><format attr='border-width' value='0' /><format attr='margin' value='0' /></zone-style>`;
function dashboard(){
  const extH = Math.round(EXT_H / H * 100000), stripH = 100000 - extH, cw = Math.floor(100000 / TABLES.length);
  let id = 20;
  const feeds = TABLES.map((t, i) => `<zone h='${stripH}' id='${id++}' name='${x(t.sheet)}' show-title='false' w='${i === TABLES.length - 1 ? 100000 - cw * i : cw}' x='${cw * i}' y='${extH}'>${zs}</zone>`).join('\n');
  return `<dashboard name='Onboarding intelligence'>
<style><style-rule element='table'><format attr='background-color' value='#F6F7F9' /></style-rule></style>
<size sizing-mode='automatic' />
<datasources>${TABLES.map(t => `<datasource caption='${x(t.caption)}' name='${t.ds}' />`).join('')}</datasources>
<zones>
<zone h='100000' id='4' type-v2='layout-basic' w='100000' x='0' y='0'>
<zone h='100000' id='5' param='vert' type-v2='layout-flow' w='100000' x='0' y='0'>
<zone forceUpdate='true' h='${extH}' id='10' param='[${EXT.id}].[${EXT.version}].[${EXT.url}]' type-v2='dashboard-object' w='100000' x='0' y='0'>
<add-in add-in-id='${EXT.id}' extension-url='${EXT.url}' extension-version='${EXT.version}' instance-id='${crypto.randomBytes(16).toString('hex').toUpperCase()}'>
<instance-settings />
<type-settings><dashboard /></type-settings>
</add-in>
${zs}
</zone>
<zone fixed-size='${H - EXT_H}' h='${stripH}' id='11' is-fixed='true' param='horz' type-v2='layout-flow' w='100000' x='0' y='${extH}'>
${feeds}
</zone>
</zone>
</zone>
</zones>
<simple-id uuid='${guid()}' />
</dashboard>`;
}

function windows(){
  const card = `<cards><edge name='left'><strip size='160'><card type='pages' /><card type='filters' /><card type='marks' /></strip></edge><edge name='top'><strip size='2147483647'><card type='columns' /></strip><strip size='2147483647'><card type='rows' /></strip><strip size='31'><card type='title' /></strip></edge></cards>`;
  return `<windows source-height='30'>
<window class='dashboard' maximized='true' name='Onboarding intelligence'><viewpoints>${TABLES.map(t => `<viewpoint name='${x(t.sheet)}'><zoom type='entire-view' /></viewpoint>`).join('')}</viewpoints><active id='-1' /><simple-id uuid='${guid()}' /></window>
${TABLES.map(t => `<window class='worksheet' hidden='true' maximized='false' name='${x(t.sheet)}'>${card}<viewpoint><zoom type='entire-view' /></viewpoint><simple-id uuid='${guid()}' /></window>`).join('\n')}
</windows>`;
}

const refExt = `<referenced-extensions><referenced-extension><manifest manifest-version='0.1'>
<dashboard-extension extension-version='${EXT.version}' id='${EXT.id}'>
<default-locale>en_US</default-locale><name resource-id='name' />
<description>${EXT.desc}</description>
<author email='${EXT.email}' name='${x(EXT.author)}' organization='${x(EXT.org)}' website='${EXT.site}' />
<min-api-version>1.4</min-api-version>
<source-location><url>${EXT.url}</url></source-location>
<icon />
<permissions><permission>full data</permission></permissions>
</dashboard-extension>
<resources><resource id='name'><text locale='en_US'>${x(EXT.name)}</text></resource></resources>
</manifest>
<referenced-views><referenced-view instances='1' viewId='Onboarding intelligence' /></referenced-views>
</referenced-extension></referenced-extensions>`;

const dsXml = TABLES.map(datasource).join('\n');
const twb = `<?xml version='1.0' encoding='utf-8' ?>
<workbook original-version='18.1' source-build='2026.3' version='18.1' xmlns:user='http://www.tableausoftware.com/xml/user'>
<document-format-change-manifest><Extensions /><AnimationOnByDefault /><MarkAnimation /><SheetIdentifierTracking /><WindowsPersistSimpleIdentifiers /></document-format-change-manifest>
<preferences />
<datasources>
${dsXml}
</datasources>
<worksheets>
${TABLES.map(feedSheet).join('\n')}
</worksheets>
<dashboards>
${dashboard()}
</dashboards>
${windows()}
${refExt}
</workbook>
`.replace(/\n/g, '\r\n');
const out = path.join(__dirname, PKG ? 'Onboarding Intelligence.pkg.twb' : 'Onboarding Intelligence.twb');
fs.writeFileSync(out, twb);
console.log('wrote', out, TABLES.map(t => `${t.file}: ${t.cols.map(c => c.name + ':' + c.type[0]).join(', ')}`).join('\n'));
