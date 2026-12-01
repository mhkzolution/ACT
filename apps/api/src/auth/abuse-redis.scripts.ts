export const IP_ADMISSION_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local eventId = ARGV[4]
local cutoff = now - window

redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
redis.call('ZADD', key, now, eventId)

local count = redis.call('ZCARD', key)
local newest = redis.call('ZREVRANGE', key, 0, 0, 'WITHSCORES')
local ttl = math.ceil((tonumber(newest[2]) + window - now) / 1000)
if ttl < 1 then ttl = 1 end
redis.call('EXPIRE', key, ttl)

if count <= limit then
  return {1, count, 0}
end

local mustExpire = count - (limit - 1)
local boundary = redis.call('ZRANGE', key, mustExpire - 1, mustExpire - 1, 'WITHSCORES')
local retryMs = tonumber(boundary[2]) + window - now
local retryAfter = math.ceil(retryMs / 1000)
if retryAfter < 1 then retryAfter = 1 end
return {0, count, retryAfter}
`;

export const EMAIL_ADMISSION_SCRIPT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local eventId = ARGV[3]
local cutoff = now - window

local function clean(key)
  if key and key ~= '' then
    redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
  end
end

local function countAdmissions(key)
  if not key or key == '' then
    return 0
  end
  local total = 0
  local members = redis.call('ZRANGE', key, 0, -1)
  for _, member in ipairs(members) do
    if string.sub(member, 1, 2) == 'a:' then
      total = total + 1
    end
  end
  return total
end

local function touch(key)
  if not key or key == '' then
    return
  end
  local newest = redis.call('ZREVRANGE', key, 0, 0, 'WITHSCORES')
  if newest[2] then
    local ttl = math.ceil((tonumber(newest[2]) + window - now) / 1000)
    if ttl < 1 then ttl = 1 end
    redis.call('EXPIRE', key, ttl)
  end
end

clean(KEYS[1])
clean(KEYS[2])
local sequence = countAdmissions(KEYS[1]) + countAdmissions(KEYS[2]) + 1
redis.call('ZADD', KEYS[1], now, 'a:' .. eventId)
touch(KEYS[1])
touch(KEYS[2])
return sequence
`;

export const EMAIL_FAILURE_SCRIPT = `
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local eventId = ARGV[3]
local cutoff = now - window

local function clean(key)
  if key and key ~= '' then
    redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
  end
end

local function touch(key)
  if not key or key == '' then
    return
  end
  local newest = redis.call('ZREVRANGE', key, 0, 0, 'WITHSCORES')
  if newest[2] then
    local ttl = math.ceil((tonumber(newest[2]) + window - now) / 1000)
    if ttl < 1 then ttl = 1 end
    redis.call('EXPIRE', key, ttl)
  end
end

clean(KEYS[1])
clean(KEYS[2])
redis.call('ZADD', KEYS[1], now, 'f:' .. eventId)
touch(KEYS[1])
touch(KEYS[2])
return 1
`;

export const EMAIL_RESET_SCRIPT = `
local removed = 0
for index = 1, #KEYS do
  removed = removed + redis.call('DEL', KEYS[index])
end
return removed
`;
