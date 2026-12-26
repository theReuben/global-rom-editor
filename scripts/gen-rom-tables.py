"""
Generates src/import/rom-tables.ts: what the numbers inside a Gen 3 game
mean, read from the pret decomps (and emerald-expansion) rather than typed
in. Names only; where things are in a ROM is always worked out from the ROM.

Usage: python3 scripts/gen-rom-tables.py <pokeemerald> <pokefirered> <pokeruby> <pokeemerald-expansion> > src/import/rom-tables.ts
"""
import json, os, re, subprocess, sys, tempfile

here = os.path.dirname(os.path.abspath(__file__))
src = open(f'{here}/gen-script-commands.py', encoding='utf-8').read()
lib = {'__name__': 'lib'}
exec(compile(src[:src.index('\nroot = sys.argv[1]')], 'gen-script-commands.py', 'exec'), lib)

def text(p):
    return open(p, encoding='utf-8').read() if os.path.exists(p) else ''

blank = tempfile.mkdtemp()
os.makedirs(f'{blank}/constants', exist_ok=True)
open(f'{blank}/constants/map_event_ids.h', 'w').close()  # made while building; nothing we need

def constants(root, header, prefix):
    """name -> value, worked out by the C preprocessor and compiler."""
    names = list(dict.fromkeys(re.findall(r'\b(%s\w+)' % prefix, text(f'{root}/include/{header}'))))
    code = ''.join(f'#include "{h}"\n' for h in ('config.h', 'config/general.h', 'constants/global.h') if os.path.exists(f'{root}/include/{h}'))
    code += f'#include "{header}"\n' + ''.join(f'\n#ifdef {n}\nLINE_{n} = {n}\n#endif' for n in names)
    out = subprocess.run(['gcc', '-E', '-P', '-I', f'{root}/include', '-idirafter', blank, *(['-DFIRERED'] if root != sys.argv[4] else []), '-DRUBY', '-DENGLISH', '-DREVISION=0', '-DMODERN=1', '-x', 'c', '-'], input=code, capture_output=True, text=True).stdout
    values = {}
    for m in re.finditer(r'enum[^{;]*\{([^}]*)\}', out):
        n = 0
        for e in [x.strip() for x in m.group(1).split(',') if x.strip()]:
            k, _, v = e.partition('=')
            if v.strip():
                n = eval(re.sub(r'\b[A-Z]\w*', lambda q: str(values.get(q.group(0), 0)), v), {})
            values[k.strip()] = n
            n += 1
    for m in re.finditer(r'^LINE_(\w+) = (.+)$', out, re.M):
        try:
            values[m.group(1)] = eval(re.sub(r'\b[A-Z]\w*', lambda q: str(values[q.group(0)]), m.group(2)), {})
        except Exception:
            pass
    return {k: v for k, v in values.items() if k.startswith(prefix) and k in names}

def commands(root):
    # Ruby keeps its macros elsewhere.
    at = next(d for d in ('asm/macros', 'include/macros') if os.path.exists(f'{root}/{d}/event.inc'))
    macros = {}
    for f in ('map.inc', 'event.inc'):
        for block in re.split(r'^\s*\.macro\s+', text(f'{root}/{at}/{f}'), flags=re.M)[1:]:
            body = block.split('.endm')[0]
            # Warnings, and the separate wait after some specials, are not part of a command.
            body = re.sub(r'\.if [^\n]*\n\s*(\.warning|waitstate)[^\n]*\n\s*\.endif', '', body)
            # Some also wait for what they began.
            if 'SCR_OP' in body or '.byte 0x' in body:
                body = re.sub(r'\n\s*waitmovement\s*$', '\n', body.rstrip() if not body.startswith('waitmovement') else body)
            head, *rest = body.split('\n')
            macros[head.split()[0].rstrip(':,').strip()] = rest
    macros.setdefault('map', ['.byte \\map', '.byte \\num'])
    table = text(f'{root}/data/script_cmd_table.inc')
    ops = lib['opcodes'](root) if os.path.exists(f'{root}/include/constants/script_commands.h') else {}
    if not ops:
        ops = {m.group(1): i for i, m in enumerate(re.finditer(r'^\s*script_cmd_table_entry (SCR_OP_\w+)', table, re.M))}
    for lines in macros.values():
        for l in lines:
            m = re.match(r'\s*\.byte\s+(0x[0-9a-fA-F]+)\b', l)
            if m:
                ops[m.group(1)] = int(m.group(1), 16)
    lib['NAMES'].clear()
    count = len(re.findall(r'ScrCmd_\w+|script_cmd_table_entry SCR_OP', table)) if 'script_cmd_table_entry SCR_OP' not in table else len(re.findall(r'^\s*script_cmd_table_entry SCR_OP', table, re.M))
    out = {}
    for name, lines in macros.items():
        for op, _, args, varies in lib['parse'](lines, ops, macros):
            if op is None or op >= count:
                continue
            if op == 0x5c and root != sys.argv[4]:
                out[op] = 'trainerbattle ?'
            elif not varies:
                known = out.get(op)
                # A command's own macro comes before others that use it.
                if known is None or len(known.split()[0]) > len(name) and len(known.split()) == len(args) + 1:
                    out[op] = ' '.join([name] + [str(a['size']) for a in args])
    return [out.get(i, '') for i in range(count)]

def by_number(values, prefix, skip=r'$^', most=1023):
    out = []
    for k, v in values.items():
        k = k[len(prefix):]
        if not isinstance(v, int) or v < 0 or v > most or re.search(skip, k):
            continue
        out += [''] * (v + 1 - len(out))
        out[v] = out[v] or k
    return out

def battle_music(root, songs):
    """What plays against wild Pokemon, trainers, and each class of trainer, from GetBattleBGM."""
    body = next(m.group(0) for f in ('src/pokemon.c', 'src/pokemon_3.c') for m in [re.search(r'^(?:static )?u16 (?:GetBattleBGM|GetMUS_ForBattle)\(void\)\s*\{.*?^\}', text(f'{root}/{f}'), re.S | re.M)] if m)
    classes = {k: v for h in ('trainers.h', 'opponents.h') for k, v in constants(root, f'constants/{h}', 'TRAINER_CLASS_').items()}
    out, waiting, told = {}, [], False
    for line in re.search(r'^( +)switch \((?!GetMonData).*?^\1\}', body, re.S | re.M).group(0).split('\n'):
        m = re.search(r'\bcase (\w+):|\b(default):', line)
        r = re.search(r'return (MUS_\w+)', line)
        if m:
            waiting = ([] if told else waiting) + [m.group(1) or m.group(2)]
            told = False
        if r and re.match(r'\s{8,}', line):
            # The last word on a class wins; earlier ones are for special fights.
            told = True
            for w in waiting:
                out[w] = r.group(1)
    number = lambda k: classes[k] if k in classes else int(k, 0)
    return {'wild': songs[re.findall(r'return (MUS_\w+)', body)[-1]], 'trainer': songs[out.pop('default')], 'classes': {number(k): songs[v] for k, v in out.items()}}

def specials(root):
    return [re.sub(r'^ScrSpecial_', '', x) for x in re.findall(r'^\s*def_special (\w+)', text(f'{root}/data/specials.inc'), re.M)]

def steps(root):
    """What each byte of a movement does."""
    at = next(d for d in ('asm/macros', 'include/macros') if os.path.exists(f'{root}/{d}/movement.inc'))
    body, out = text(f'{root}/{at}/movement.inc'), []
    values = constants(root, 'constants/event_object_movement.h', 'MOVEMENT_ACTION_')
    n = 0
    for m in re.finditer(r'^\s*(?:create_movement_action (\w+)(?:, *(\w+))?|enum_start *(\w*))', body, re.M):
        if not m.group(1):
            n = int(m.group(3) or '0', 0)
            continue
        v = values.get(m.group(2)) if m.group(2) else n
        n += 1
        if isinstance(v, int) and v < 254:
            out += [''] * (v + 1 - len(out))
            out[v] = out[v] or m.group(1)
    return out

def begin(root):
    """Where a new game starts, and how big that place is, to know it again by."""
    warps = list(re.finditer(r'SetWarpDestination\(MAP_GROUP\((\w+)\)[^;]*?(-?\d+), (-?\d+)\);', text(f'{root}/src/new_game.c')))
    # The expansion can be built for either region; Hoenn is its own.
    warp = next((w for w in warps if 'TRUCK' in w.group(1)), warps[0])
    groups = json.load(open(f'{root}/data/maps/map_groups.json'))
    for g, name in enumerate(groups['group_order']):
        for n, m in enumerate(groups[name]):
            j = json.load(open(f'{root}/data/maps/{m}/map.json'))
            if j['id'] == warp.group(1):
                l = next(x for x in json.load(open(f'{root}/data/layouts/layouts.json'))['layouts'] if x.get('id') == j['layout'])
                return {'group': g, 'map': n, 'w': int(l['width']), 'h': int(l['height']), 'x': int(warp.group(2)), 'y': int(warp.group(3))}

roots = dict(zip(('emerald', 'firered', 'ruby', 'expansion'), sys.argv[1:5]))
GFX = {'ball': r'^ITEM_BALL$', 'nurse': r'^NURSE$', 'cut': r'^(CUTTABLE_TREE|CUT_TREE)(_FRLG)?$', 'rocksmash': r'^(BREAKABLE_ROCK|ROCK_SMASH_ROCK)(_FRLG)?$', 'strength': r'^PUSHABLE_BOULDER(_FRLG)?$'}
print('''// GENERATED by scripts/gen-rom-tables.py - do not hand-edit.

/** What the numbers in one family of games stand for. */
export interface RomFamily {
  /** Metatile behaviours, by number. */
  behaviours: string[]
  movements: string[]
  /** Pictures on maps that mean something to the game. */
  pictures: { ball: number[]; nurse: number[]; cut: number[]; rocksmash: number[]; strength: number[] }
  /** Every picture on maps, by number. */
  looks: string[]
  /** Script commands by number: a name, then the size of each argument; '?' when that varies. */
  commands: string[]
  /** Routines that scripts can call, by number. */
  specials: string[]
  /** Things people do when they move, by number. */
  steps: string[]
  /** Story switches by number, and numbers from 0x4000 and 0x8000 on. */
  flags: string[]
  vars: string[]
  hands: string[]
  /** Where a new game starts, how big that place is, and where in it (-1 is the middle). */
  begin: { group: number; map: number; w: number; h: number; x: number; y: number }
  /** Songs and sounds by number. */
  songs: string[]
  /** Songs for wild battles, trainers, and some classes of trainer. */
  battle: { wild: number; trainer: number; classes: Record<number, number> }
}
export type FamilyName = 'emerald' | 'firered' | 'ruby' | 'expansion'
''')
print('export const FAMILIES: Record<FamilyName, RomFamily> = {')
for f, root in roots.items():
    mb = by_number(constants(root, 'constants/metatile_behaviors.h', 'MB_'), 'MB_')
    mv = by_number(constants(root, 'constants/event_object_movement.h', 'MOVEMENT_TYPE_') or constants(root, 'constants/event_object_movement_constants.h', 'MOVEMENT_TYPE_'), 'MOVEMENT_TYPE_', r'^COUNT$')
    gfx = constants(root, 'constants/event_objects.h', 'OBJ_EVENT_GFX_')
    if not gfx:
        gfx = constants(root, 'constants/event_objects.h', 'MAP_OBJ_GFX_')
    pics = {k: sorted({v for n, v in gfx.items() if re.match(r, re.sub(r'^\w*?_GFX_', '', n))}) for k, r in GFX.items()}
    looks = by_number({'X_' + re.sub(r'^\w*?_GFX_', '', k): v for k, v in gfx.items()}, 'X_', r'^(NUM|COUNT|VAR|SPECIES|LAST|FIRST)')
    cmd = commands(root)
    fl = by_number(constants(root, 'constants/flags.h', 'FLAG_'), 'FLAG_', r'^(TRAINER_FLAG|TEMP_FLAGS|DAILY_FLAGS|SPECIAL_FLAGS|SYSTEM_FLAGS|FLAGS_COUNT|UNUSED|0x)|_(START|END)$', 0xfff)
    va = constants(root, 'constants/vars.h', 'VAR_')
    low = by_number({k: v - 0x4000 for k, v in va.items() if 0x4000 <= v < 0x4400}, 'VAR_', r'^(UNUSED|0x)|_(START|END)$')
    high = by_number({k: v - 0x8000 for k, v in va.items() if 0x8000 <= v < 0x8020}, 'VAR_', r'_(START|END)$')
    more = ''.join(f'    {k}: {json.dumps(" ".join(x or "-" for x in v))}.split(" "),\n' for k, v in (('specials', specials(root)), ('steps', steps(root)), ('flags', fl), ('vars', low), ('hands', high)))
    songs = {**constants(root, 'constants/songs.h', 'MUS_'), **constants(root, 'constants/songs.h', 'SE_'), **constants(root, 'constants/songs.h', 'PH_')}
    songs = {k: v for k, v in songs.items() if not re.search('_(START|END|COUNT|NONE)$', k)}
    sys.stderr.write(f'{f}: {len(mb)} behaviours, {len(mv)} movements, {pics}, {sum(1 for c in cmd if c)} of {len(cmd)} commands; missing {[hex(i) for i, c in enumerate(cmd) if not c][:40]}\n')
    print(f'  {f}: {{\n    behaviours: {json.dumps(" ".join(x or "-" for x in mb))}.split(" "),\n    movements: {json.dumps(" ".join(x or "-" for x in mv))}.split(" "),\n    pictures: {json.dumps(pics)},\n    looks: {json.dumps(" ".join(x or "-" for x in looks))}.split(" "),\n    commands: {json.dumps("|".join(cmd))}.split("|"),\n    songs: {json.dumps(" ".join(x or "-" for x in by_number(songs, "")))}.split(" "),\n{more}    begin: {json.dumps(begin(root))},\n    battle: {json.dumps(battle_music(root, songs))},\n  }},')
print('}\n')
items = by_number(constants(roots['emerald'], 'constants/items.h', 'ITEM_'), 'ITEM_', r'^(USE|TO|HAS|LIST|TYPE|B_|FIRST|LAST|HM|TM|\w*_COUNT)|^(0|LIST)|_(START|END|FIRST|LAST)$')
other = by_number(constants(roots['firered'], 'constants/items.h', 'ITEM_'), 'ITEM_', r'^(USE|TO|HAS|LIST|TYPE|B_|FIRST|LAST|HM|TM|\w*_COUNT)|^(0|LIST)|_(START|END|FIRST|LAST)$')
clash = [(a, b) for a, b in zip(items, other) if a and b and a != b]
sys.stderr.write(f'items: {len(items)}, {len(other)}; differ: {clash[:12]}\n')
print(f'/** Items by number in every original Gen 3 game. */\nexport const ROM_ITEMS = {json.dumps(" ".join((a or b or "-") for a, b in zip(items + [""] * (len(other) - len(items)), other + [""] * (len(items) - len(other)))))}.split(" ")')
