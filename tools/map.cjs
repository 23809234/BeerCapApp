// Rebuilds data/world.json (map shapes and where each maker sits). Only needed when a maker in data/makers.json gets a new city.
// In an empty folder: npm i world-atlas us-atlas d3-geo topojson-client topojson-simplify all-the-cities, then: node map.cjs <path to this repo>
const REPO=process.argv[2];
const fs=require('fs');const topo=require('topojson-client'),simp=require('topojson-simplify'),geo=require('d3-geo');const cities=require('all-the-cities');
const prep=(file,q)=>{let t=JSON.parse(fs.readFileSync(file));t=simp.presimplify(t);return simp.simplify(t,q)};
const W=2000;const proj=geo.geoNaturalEarth1().rotate([-11,0]);
const w=prep('node_modules/world-atlas/countries-50m.json',.04),u=prep('node_modules/us-atlas/states-10m.json',.03);
const fc=topo.feature(w,w.objects.countries);fc.features=fc.features.filter(f=>f.properties.name!=='Antarctica');proj.fitWidth(W,fc);
const path=geo.geoPath(proj).digits(1);const b=path.bounds(fc);const H=Math.ceil(b[1][1]);
// biggest piece only, so France is framed as France and not with its islands overseas
const main=f=>{const g=f.geometry;if(g.type!=='MultiPolygon')return f;let best=null,a=0;for(const c of g.coordinates){const p={type:'Polygon',coordinates:c},x=path.area(p);if(x>a){a=x;best=p}}return best||f};
const shape=f=>{const d=path(f);if(!d)return null;const m=main(f),[[x0,y0],[x1,y1]]=path.bounds(m),c=path.centroid(m);return{name:f.properties.name,box:[x0,y0,x1-x0,y1-y0].map(v=>+v.toFixed(1)),at:c.map(v=>+v.toFixed(1)),d}};
const countries=fc.features.map(shape).filter(Boolean),states=topo.feature(u,u.objects.states).features.map(shape).filter(Boolean).filter(s=>!/Samoa|Guam|Mariana|Puerto|Virgin Is/.test(s.name));
// makers
const mk=JSON.parse(fs.readFileSync(REPO+'/data/makers.json'));const CC={'United States':'US',Germany:'DE',Mexico:'MX',England:'GB',Scotland:'GB',Italy:'IT',Japan:'JP',Belgium:'BE',Netherlands:'NL',Canada:'CA',Ireland:'IE',India:'IN','Czech Republic':'CZ',Jamaica:'JM',Portugal:'PT',China:'CN'};
const US={Alabama:'AL',Alaska:'AK',Arizona:'AZ',Arkansas:'AR',California:'CA',Colorado:'CO',Georgia:'GA',Hawaii:'HI',Illinois:'IL',Kentucky:'KY',Louisiana:'LA',Maryland:'MD',Massachusetts:'MA',Michigan:'MI',Mississippi:'MS',Missouri:'MO','New York':'NY','North Carolina':'NC',Oregon:'OR',Pennsylvania:'PA',Tennessee:'TN',Texas:'TX',Utah:'UT',Virginia:'VA',Washington:'WA',Wisconsin:'WI'};
const CA={Ontario:'08',Quebec:'10','New Brunswick':'04'};const n=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/^saint /,'st. ');
const alias={'Mexico City':'Mexico City','Breendonk':'Puurs','Kailua-Kona':'Kailua-Kona','Frankfurt':'Frankfurt am Main','Plzeň':'Pilsen','St. Louis':'St. Louis'};
const pins={},miss=[];for(const m of mk){if(!m.city)continue;const cc=CC[m.country],want=[m.city,alias[m.city]].filter(Boolean).map(n);let c=cities.filter(x=>x.country===cc&&want.includes(n(x.name))&&(cc!=='US'||x.adminCode===US[m.region])&&(cc!=='CA'||x.adminCode===CA[m.region])).sort((a,b)=>b.population-a.population)[0];
 if(!c){miss.push([m.id,m.city,m.region,m.country]);continue}pins[m.id]=c.loc.coordinates}
console.log('no city match',JSON.stringify(miss));

const xy=Object.fromEntries(Object.entries(pins).map(([id,p])=>[id,proj(p).map(v=>+v.toFixed(1))]));
fs.writeFileSync(REPO+'/data/world.json','{"w":'+W+',"h":'+H+',\n"countries":[\n'+countries.map(c=>JSON.stringify(c)).join(',\n')+'],\n"states":[\n'+states.map(c=>JSON.stringify(c)).join(',\n')+'],\n"pins":'+JSON.stringify(xy)+'}\n');
const mc=new Set(mk.map(m=>m.country).filter(Boolean)),names=new Set(countries.map(c=>c.name));console.log('not a map name:',[...mc].filter(c=>!names.has(c)));
