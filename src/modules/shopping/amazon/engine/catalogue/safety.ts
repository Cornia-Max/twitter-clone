import { shelf } from './make';

/* What a home is protected with, and what keeps it running when the street is dark. */

const camera = shelf('Electronics', 'Security & Surveillance', 'Surveillance Cameras');
const lock = shelf('Tools & Home Improvement', 'Hardware', 'Door Locks & Deadbolts');
const alarm = shelf('Electronics', 'Security & Surveillance', 'Home Security Systems');
const light = shelf('Tools & Home Improvement', 'Lighting & Ceiling Fans', 'Security Lights');
const energy = shelf('Tools & Home Improvement', 'Electrical', 'Generators & Portable Power');
const net = shelf('Computers', 'Networking Products', 'Routers');

export const SAFETY = [
  camera(
    'Google',
    'Google Nest Cam Outdoor (Wired, 2nd Gen), 2K HDR Security Camera with Night Vision and Alerts, Weatherproof, Snow',
    149.99,
    { kind: 'camera', colour: '#f1f1ef' },
    {
      kg: 0.6,
      words: 'security camera outdoor nest ring surveillance house burglar thief alarm',
      tags: ['2K', 'Night vision'],
      about: [
        'Tells people, animals and cars apart and sends an alert to your phone',
        'Night vision up to 20 feet',
        'Live view and history in the Google Home app',
        'Needs Wi-Fi and a power outlet'
      ]
    }
  ),
  camera(
    'Google',
    'Google Nest Cam Indoor (Wired, 3rd Gen), 2K HDR Security Camera for Inside, Snow',
    99.99,
    { kind: 'camera', colour: '#e9e7e2', text: 'indoor' },
    {
      kg: 0.4,
      words: 'security camera indoor nest room server surveillance',
      tags: ['2K', 'Indoor'],
      about: [
        'Watches a room with a 152 degree view',
        'Alerts for people and animals',
        'Works with the Google Home app'
      ]
    }
  ),
  camera(
    'Ring',
    'Ring Floodlight Cam Wired Plus, Outdoor Security Camera with 2000 Lumens Motion-Activated Lights and Siren, Black',
    179.99,
    { kind: 'floodcam', colour: '#1d1e21' },
    {
      kg: 1.6,
      words: 'security camera floodlight light outdoor siren burglar',
      tags: ['1080p', 'Floodlight'],
      about: [
        'Two bright LED lights turn on when something moves',
        'Hardwired: replaces an outdoor light',
        'Color night vision'
      ]
    }
  ),
  light(
    'LEONLITE',
    'LEONLITE LED Security Floodlight with Motion Sensor, 3500 Lumens, Dusk to Dawn, Waterproof, 2 Heads, White',
    45.99,
    { kind: 'floodlight', colour: '#eceef0' },
    {
      kg: 0.9,
      words: 'motion light security flood outdoor burglar',
      tags: ['3500 lm', 'Motion sensor'],
      about: ['Lights up the yard as soon as something moves', 'Range up to 70 feet']
    }
  ),
  lock(
    'Schlage',
    'Schlage Encode Smart WiFi Deadbolt with Camelot Trim, Highest Security Grade, Satin Nickel, BE489WB CAM 619',
    249,
    { kind: 'deadbolt', colour: '#b9b4aa' },
    {
      kg: 1.9,
      words: 'lock door smart deadbolt security burglar',
      tags: ['Grade AAA'],
      about: ['The highest residential security grade', 'Built-in Wi-Fi and alarm', 'Up to 100 access codes']
    }
  ),
  alarm(
    'Ring',
    'Ring Alarm Security Kit, 8 Piece (2nd Gen), Home Security System with Base Station, Keypad, Contact and Motion Sensors',
    249.99,
    { kind: 'alarmkit', colour: '#f4f5f6' },
    {
      kg: 1.8,
      words: 'alarm security system burglar siren door window sensor',
      tags: ['8 pieces', 'Siren'],
      about: [
        '104 dB siren in the base station',
        'Contact sensors for doors and windows, a motion detector for the hall',
        'Can be connected to a control room'
      ]
    }
  ),
  energy(
    'EF ECOFLOW',
    'EF ECOFLOW Portable Power Station DELTA 2, 1024Wh LiFePO4 Battery, 1800W AC Output, Fast Charging, Backup for Home',
    799,
    { kind: 'powerstation', colour: '#2b2d31' },
    {
      kg: 12,
      words: 'power station battery backup outage solar generator blackout',
      tags: ['1024 Wh', '1800 W'],
      about: [
        'Runs a router and a fridge for about half a day',
        '1800 W of output, enough for one workstation for half an hour to two hours',
        'Takes over in 30 ms when the power goes out'
      ]
    }
  ),
  energy(
    'EF ECOFLOW',
    'EF ECOFLOW DELTA Pro 3 Portable Power Station, 4096Wh LFP Battery, 4000W AC Output, 120/240V, Whole Home Backup',
    2899,
    { kind: 'powerstation', colour: '#3a3d42', text: 'PRO' },
    {
      kg: 51.5,
      words: 'power station battery backup outage whole home server blackout',
      tags: ['4096 Wh', '4000 W'],
      about: ['4000 W of continuous output', 'Runs a router and a fridge for two days', 'Takes over in 10 ms']
    }
  ),
  energy(
    'Honda',
    'Honda EU2200i 2200-Watt 120-Volt Super Quiet Portable Inverter Generator, 1800W Rated, 0.95 gal Tank',
    1199,
    { kind: 'generator', colour: '#c8202f' },
    {
      kg: 21,
      freight: true,
      words: 'generator gasoline backup power outage blackout hurricane',
      tags: ['2200 W', '48 to 57 dB'],
      about: [
        'Runs 3 to 8 hours on one tank of gasoline',
        'Clean power for computers',
        'For use outdoors only, far from windows and doors'
      ]
    }
  ),
  net(
    'Starlink',
    'Starlink Standard Kit, High-Speed Satellite Internet with Dish, Kickstand, Router and Cables',
    349,
    { kind: 'dish', colour: '#f2f3f4' },
    {
      kg: 6.9,
      words: 'satellite internet dish backup second line rural outage',
      tags: ['Satellite'],
      about: [
        'Internet that needs no cable in the street',
        'Set up in minutes with a clear view of the sky',
        'Needs 75 to 100 W of power'
      ]
    }
  ),
  net(
    'GL.iNet',
    'GL.iNet GL-X3000 Spitz AX 5G Cellular Gateway Router, Dual SIM, Wi-Fi 6 AX3000, Automatic Failover Backup Internet',
    389.9,
    { kind: 'cellrouter', colour: '#26282c' },
    {
      kg: 1.1,
      words: 'backup internet second line 4g 5g lte failover router mobile',
      tags: ['5G', 'Failover'],
      about: [
        'Switches to the mobile network by itself when the line is dead',
        'Two SIM slots',
        'Comes back to the line when it works again'
      ]
    }
  )
];
