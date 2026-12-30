-- Radical Red 4.1 -> calculator box sync, for mGBA 0.10 or newer.
-- Load it in mGBA with Tools > Scripting > File > Load script.
--
-- It only ever READS game memory. It answers GET /box with the raw party and PC
-- records, and the app does all the decoding (lib/mgba/decode.ts).

local PORT = 8888

-- Addresses from the Complete FireRed Upgrade source (the engine RR is built on).
local SPECIES_TABLE_POINTER = 0x08000144
local RR41_SPECIES_TABLE = 0x094042CC
local PARTY_COUNT, PARTY, PARTY_SIZE = 0x02024029, 0x02024284, 100
local TRAINER_POINTER = 0x0300500C -- the trainer ID is 10 bytes into this block
local PROGRESS_POINTER = 0x03005008 -- the flags below 0x900, badges among them, are 0xEE0 bytes into this block
local FLAGS, FLAGS_SIZE = 0x0203B174, 0xEA -- flags 0x900 and up; they decide how abilities work
local IN_BATTLE = 0x03003529 -- bit 1
local BATTLE_TYPE = 0x02022B4C -- bit 0: double battle, bit 3: against a trainer
local OPPONENT = 0x020386AE -- the trainer's number
local ON_FIELD = 0x02023BCE -- party positions of the four battlers
local BATTLERS, BATTLERS_SIZE = 0x02023BE4, 4 * 88 -- the four Pokemon on the field, live
local WEATHER, SIDES = 0x02023F1C, 0x02023DDE -- sides: Reflect and Light Screen, two bytes each
local TERRAIN = 0x0203E028
local ENGINE_POINTER, TRICK_ROOM, TAILWIND = 0x0203E038, 3, 0x13 -- turns left; Tailwind has one per side
local BATTLE_EFFECT = 0x0203B5A6 -- game variable 0x5119; 12 is a permanent Trick Room
local ENEMY_PARTY = 0x0202402C
local BOX_MON_SIZE, BOX_SLOTS = 58, 30
local BOX_BYTES = BOX_MON_SIZE * BOX_SLOTS

local BOXES = {}
for i = 0, 18 do BOXES[i + 1] = 0x02029318 + i * BOX_BYTES end
for i = 0, 2 do BOXES[20 + i] = 0x0203CB44 + i * BOX_BYTES end
for i = 0, 1 do BOXES[23 + i] = 0x02027434 + i * BOX_BYTES end
BOXES[25] = 0x02024638

local function hex(bytes)
	return (bytes:gsub(".", function(c) return string.format("%02x", c:byte()) end))
end

local function snapshot()
	if not emu then
		return '{"ok":false,"error":"no-game"}'
	end
	if emu:read32(SPECIES_TABLE_POINTER) ~= RR41_SPECIES_TABLE then
		return '{"ok":false,"error":"wrong-game"}'
	end

	local party, boxes = {}, {}
	local count = emu:read8(PARTY_COUNT)
	if count <= 6 then
		for i = 0, count - 1 do
			party[#party + 1] = '"' .. hex(emu:readRange(PARTY + i * PARTY_SIZE, PARTY_SIZE)) .. '"'
		end
	end
	-- Before a save is loaded the party is empty and box memory means nothing.
	if #party > 0 then
		for _, address in ipairs(BOXES) do
			local box = emu:readRange(address, BOX_BYTES)
			for slot = 0, BOX_SLOTS - 1 do
				local at = slot * BOX_MON_SIZE
				local lo, hi = box:byte(at + 29, at + 30) -- species
				if lo + hi > 0 then
					boxes[#boxes + 1] = '"' .. hex(box:sub(at + 1, at + BOX_MON_SIZE)) .. '"'
				end
			end
		end
	end
	local save = ""
	if emu:read8(IN_BATTLE) & 2 ~= 0 then
		local enemies = {}
		for i = 0, 5 do
			local mon = emu:readRange(ENEMY_PARTY + i * PARTY_SIZE, PARTY_SIZE)
			if mon:byte(33) + mon:byte(34) > 0 then enemies[#enemies + 1] = '"' .. hex(mon) .. '"' end
		end
		local kind, engine = emu:read8(BATTLE_TYPE), emu:read32(ENGINE_POINTER)
		local hasEngine = engine >= 0x02000000 and engine < 0x0203FF00
		save = string.format(',"battle":{"trainer":%d,"double":%s,"active":%d,"party":[%s]',
			kind & 8 ~= 0 and emu:read16(OPPONENT) or 0, tostring(kind & 1 ~= 0), emu:read8(ON_FIELD + 2), table.concat(enemies, ","))
		save = save .. string.format(',"slots":"%s","mons":"%s","weather":"%s","sides":"%s","terrain":%d,"tailwind":"%s","trickRoom":%s}',
			hex(emu:readRange(ON_FIELD, 8)), hex(emu:readRange(BATTLERS, BATTLERS_SIZE)),
			hex(emu:readRange(WEATHER, 2)), hex(emu:readRange(SIDES, 4)),
			emu:read8(TERRAIN), hasEngine and hex(emu:readRange(engine + TAILWIND, 2)) or "0000",
			tostring((hasEngine and emu:read8(engine + TRICK_ROOM) > 0) or emu:read8(BATTLE_EFFECT) == 12))
	end
	local block = emu:read32(TRAINER_POINTER)
	if block >= 0x02000000 and block < 0x0203FFF0 then
		save = save .. ',"trainer":"' .. hex(emu:readRange(block + 10, 4)) .. '","flags":"' .. hex(emu:readRange(FLAGS, FLAGS_SIZE)) .. '"'
	end
	local progress = emu:read32(PROGRESS_POINTER)
	if progress >= 0x02000000 and progress < 0x0203F000 then
		save = save .. ',"progress":"' .. hex(emu:readRange(progress + 0xEE0, 0x120)) .. '"'
	end
	return '{"ok":true,"party":[' .. table.concat(party, ",") .. '],"boxes":[' .. table.concat(boxes, ",") .. "]" .. save .. "}"
end

local function response(status, body)
	return table.concat({
		"HTTP/1.1 " .. status,
		"Content-Type: application/json",
		"Content-Length: " .. #body,
		"Access-Control-Allow-Origin: *",
		"Cache-Control: no-store",
		"Connection: keep-alive",
		"", body,
	}, "\r\n")
end

local clients, nextId = {}, 1

-- mGBA only services sockets once per frame. Connections stay open between
-- requests, and close after this many frames without one.
local MAX_IDLE_FRAMES = 3600

-- mGBA 0.10 closes a socket a second time when its Lua object is collected. By
-- then Windows may have given the same handle to a newer connection, which would
-- be cut off. Collecting straight away gets the second close out of the way.
local function drop(id)
	local client = clients[id]
	if client then
		clients[id] = nil
		client.sock:close()
		client.sock = nil
		collectgarbage()
	end
end

-- Sends as much as the socket takes; the next frame sends the rest.
local function flush(client)
	while #client.out > 0 do
		local sent = client.sock:send(client.out)
		if not sent or sent <= 0 then return end
		client.out = client.out:sub(sent + 1)
	end
end

local function answer(request)
	if request:match("^GET ([^ ?]+)") ~= "/box" then
		return response("404 Not Found", '{"ok":false,"error":"not-found"}')
	end
	local ok, body = pcall(snapshot)
	if not ok then
		console:error("Box sync: " .. tostring(body))
		body = '{"ok":false,"error":"read-failed"}'
	end
	return response("200 OK", body)
end

local function serve(id)
	local client = clients[id]
	client.idle = client.idle + 1
	if client.idle > MAX_IDLE_FRAMES or #client.request > 8192 then return drop(id) end
	if #client.out > 0 then return flush(client) end

	local data, err = client.sock:receive(4096)
	if not data then
		if err == "disconnected" then drop(id) end
		return
	end
	client.idle = 0
	client.request = client.request .. data
	local _, last = client.request:find("\r\n\r\n", 1, true)
	if last then
		client.out = answer(client.request)
		client.request = client.request:sub(last + 1)
		flush(client)
	end
end

local server, err = socket.bind(nil, PORT)
if server then
	local _
	_, err = server:listen(8)
end
if err then
	console:error("Box sync could not use port " .. PORT .. ": " .. tostring(err) .. ". Is the script already loaded?")
else
	server:add("received", function()
		local sock, acceptErr = server:accept()
		if not sock then
			console:error("Box sync accept failed: " .. tostring(acceptErr))
			return
		end
		local id = nextId
		nextId = id + 1
		clients[id] = { sock = sock, request = "", out = "", idle = 0 }
	end)
	callbacks:add("frame", function()
		local ids = {}
		for id in pairs(clients) do ids[#ids + 1] = id end
		for _, id in ipairs(ids) do serve(id) end
	end)
	console:log("Box sync is running on port " .. PORT .. ". Enter this PC's IP address in the app.")
end
