import 'dotenv/config';
import aisFriends from './scripts/kitimat.js';
import aisStream from './scripts/aisstream.js';


// VARS
const kitimat_locode = 'CAKTM';
const runtime = 50; // how long websocket will stay open, in minutes
const ships_data_filepath = './data/ships-data';
const aisFriendsUrl = 'https://www.aisfriends.com/api/public/v1/'; // AisFriends api
const aisWs = 'wss://stream.aisstream.io/v0/stream'; // AISStream websocket


async function init() {
	console.log(`Node version: ${process.version}`);
	const aisApiKey = process.env.API_KEY_AISSTREAM;
	const aisFriendsApiKey = process.env.AIS_KEY_AISFRIENDS;
	
	// search kitimat for ships
	await aisFriends.init(aisFriendsUrl, aisFriendsApiKey, kitimat_locode);

	// open stream
	// await aisStream.init(aisWs, aisApiKey, runtime);
}

// kick isht off!!!
init().catch(error => {
	console.error('Error:', error.message);
	process.exitCode = 1;
});
