-- Convert the plain `return { ... }` tables used by wiki.gg data modules to
-- stable JSON. This intentionally supports data-only Lua files, not arbitrary
-- MediaWiki/Scribunto modules.

local path = assert(arg[1], "usage: luajit audit-lua-table-to-json.lua <table.lua>")

local function escape_string(value)
  return '"' .. value:gsub('[%z\1-\31\\"]', function(char)
    local replacements = {
      ['"'] = '\\"',
      ['\\'] = '\\\\',
      ['\b'] = '\\b',
      ['\f'] = '\\f',
      ['\n'] = '\\n',
      ['\r'] = '\\r',
      ['\t'] = '\\t',
    }
    return replacements[char] or string.format('\\u%04x', string.byte(char))
  end) .. '"'
end

local function table_shape(value)
  local count = 0
  local max_index = 0
  for key in pairs(value) do
    count = count + 1
    if type(key) ~= 'number' or key < 1 or key % 1 ~= 0 then
      return false, 0
    end
    if key > max_index then max_index = key end
  end
  return max_index == count, max_index
end

local encode
encode = function(value, seen)
  local kind = type(value)
  if kind == 'nil' then return 'null' end
  if kind == 'boolean' then return value and 'true' or 'false' end
  if kind == 'number' then
    if value ~= value or value == math.huge or value == -math.huge then return 'null' end
    return string.format('%.17g', value)
  end
  if kind == 'string' then return escape_string(value) end
  if kind ~= 'table' then error('unsupported Lua value type: ' .. kind) end

  seen = seen or {}
  if seen[value] then error('cyclic table') end
  seen[value] = true

  local is_array, length = table_shape(value)
  local parts = {}
  if is_array then
    for index = 1, length do parts[#parts + 1] = encode(value[index], seen) end
    seen[value] = nil
    return '[' .. table.concat(parts, ',') .. ']'
  end

  local keys = {}
  for key in pairs(value) do keys[#keys + 1] = key end
  table.sort(keys, function(left, right) return tostring(left) < tostring(right) end)
  for _, key in ipairs(keys) do
    parts[#parts + 1] = escape_string(tostring(key)) .. ':' .. encode(value[key], seen)
  end
  seen[value] = nil
  return '{' .. table.concat(parts, ',') .. '}'
end

io.write(encode(assert(dofile(path))))
io.write('\n')
