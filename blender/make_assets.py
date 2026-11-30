# Builds Outbreak's low-poly props in Blender and exports one .glb each to assets/.
# Run headless from the repo folder:
#   blender --background --factory-startup --python-expr "ROOT='$PWD'; exec(open(ROOT + '/blender/make_assets.py').read())"
#
# Conventions: 1 unit = 1 cell; the origin is the bottom centre of a 1 x 1 footprint;
# the front faces Blender -Y (+Z in Three.js); colour is a vertex colour, no textures,
# no materials. Every box has its edges bevelled, so nothing is razor sharp. Furniture
# comes in variants (prop-bed-a, -b, ...), of which the game picks one a cell. The
# figure's parts are unit shapes in white and grey, sized and tinted by the game.

import json
import os
import struct
import random

import bpy
import bmesh

SCENE = 'OutbreakAssets'
OUT = os.path.join(ROOT, 'assets')  # noqa: F821 (ROOT comes from the caller; missing, this fails loudly)
SHEET = os.path.join(ROOT, 'blender', 'sheet.png')  # noqa: F821
SPACING = 1.6

WOOD = '#7a4a1e'
WOOD_LIGHT = '#c8a06a'
STEEL = '#8a9099'
DARK = '#2b2b2e'
LINEN = '#f2efe6'
BLANKET = '#3f7dff'
FRIDGE = '#7fd0ff'
STOCK = '#8ee04a'
RACK = '#e8c547'
WARD = '#d8ddd0'
MEDIC = '#3ddc6a'
LAMP = '#ffc46e'
# The figure's parts are white and grey: the game tints each by who they are.
WHITE = '#ffffff'
SHADE = '#b8b8b8'

# Each prop is a list of boxes: (x0, y0, z0, x1, y1, z1, colour).
PROPS = {
    'prop-bed': [
        (-0.40, -0.45, 0.00, 0.40, 0.45, 0.18, WOOD),
        (-0.36, -0.42, 0.18, 0.36, 0.42, 0.28, LINEN),
        (-0.37, -0.43, 0.28, 0.37, 0.10, 0.32, BLANKET),
        (-0.24, 0.20, 0.28, 0.24, 0.40, 0.35, LINEN),
        (-0.40, 0.42, 0.00, 0.40, 0.48, 0.50, WOOD),
    ],
    'prop-ward': [
        (-0.36, -0.45, 0.22, 0.36, 0.45, 0.28, STEEL),
        (-0.34, -0.43, 0.28, 0.34, 0.43, 0.36, WARD),
        (-0.35, -0.44, 0.36, 0.35, 0.05, 0.39, MEDIC),
        (-0.22, 0.20, 0.36, 0.22, 0.40, 0.42, LINEN),
        (-0.36, 0.43, 0.00, 0.36, 0.47, 0.60, STEEL),
        (-0.36, -0.47, 0.00, 0.36, -0.43, 0.45, STEEL),
    ],
    'prop-fridge': [
        (-0.30, -0.28, 0.00, 0.30, 0.30, 0.90, FRIDGE),
        (-0.30, -0.30, 0.56, 0.30, -0.28, 0.59, DARK),
        (0.20, -0.33, 0.30, 0.24, -0.28, 0.50, STEEL),
        (0.20, -0.33, 0.64, 0.24, -0.28, 0.80, STEEL),
    ],
    'prop-desk': [
        (-0.44, -0.30, 0.38, 0.44, 0.30, 0.44, WOOD_LIGHT),
        (-0.42, -0.28, 0.00, -0.36, -0.22, 0.38, WOOD),
        (0.36, -0.28, 0.00, 0.42, -0.22, 0.38, WOOD),
        (-0.42, 0.22, 0.00, -0.36, 0.28, 0.38, WOOD),
        (0.36, 0.22, 0.00, 0.42, 0.28, 0.38, WOOD),
        (-0.04, 0.10, 0.44, 0.04, 0.16, 0.52, DARK),
        (-0.20, 0.08, 0.52, 0.20, 0.12, 0.76, DARK),
    ],
    'prop-counter': [
        (-0.48, -0.25, 0.00, 0.48, 0.25, 0.46, WOOD),
        (-0.50, -0.28, 0.46, 0.50, 0.28, 0.52, WOOD_LIGHT),
        (0.16, -0.12, 0.52, 0.40, 0.12, 0.66, DARK),
    ],
    'prop-shelf': [
        (-0.46, -0.20, 0.00, -0.42, 0.20, 0.95, STEEL),
        (0.42, -0.20, 0.00, 0.46, 0.20, 0.95, STEEL),
        (-0.42, -0.20, 0.10, 0.42, 0.20, 0.14, STEEL),
        (-0.42, -0.20, 0.42, 0.42, 0.20, 0.46, STEEL),
        (-0.42, -0.20, 0.74, 0.42, 0.20, 0.78, STEEL),
        (-0.38, -0.16, 0.14, 0.38, 0.16, 0.30, STOCK),
        (-0.38, -0.16, 0.46, 0.30, 0.16, 0.62, STOCK),
        (-0.38, -0.16, 0.78, 0.10, 0.16, 0.92, STOCK),
    ],
    'prop-cell': [
        (-0.46, -0.46, 0.00, -0.40, -0.40, 0.90, STEEL),
        (0.40, -0.46, 0.00, 0.46, -0.40, 0.90, STEEL),
        (-0.46, 0.40, 0.00, -0.40, 0.46, 0.90, STEEL),
        (0.40, 0.40, 0.00, 0.46, 0.46, 0.90, STEEL),
        (-0.46, -0.46, 0.90, 0.46, -0.40, 0.96, DARK),
        (-0.46, 0.40, 0.90, 0.46, 0.46, 0.96, DARK),
        (-0.46, -0.40, 0.90, -0.40, 0.40, 0.96, DARK),
        (0.40, -0.40, 0.90, 0.46, 0.40, 0.96, DARK),
        (-0.03, -0.45, 0.00, 0.03, -0.41, 0.90, STEEL),
        (-0.03, 0.41, 0.00, 0.03, 0.45, 0.90, STEEL),
        (-0.45, -0.03, 0.00, -0.41, 0.03, 0.90, STEEL),
        (0.41, -0.03, 0.00, 0.45, 0.03, 0.90, STEEL),
    ],
    'prop-rack': [
        (-0.46, 0.10, 0.00, 0.46, 0.20, 0.95, RACK),
        (-0.46, -0.20, 0.00, 0.46, 0.20, 0.10, RACK),
        (-0.32, -0.06, 0.10, -0.24, 0.10, 0.85, DARK),
        (-0.04, -0.06, 0.10, 0.04, 0.10, 0.85, DARK),
        (0.24, -0.06, 0.10, 0.32, 0.10, 0.85, DARK),
    ],
    'street-lamp': [
        (-0.10, -0.10, 0.00, 0.10, 0.10, 0.10, DARK),
        (-0.04, -0.04, 0.10, 0.04, 0.04, 1.80, DARK),
        (-0.04, -0.34, 1.74, 0.04, -0.04, 1.80, DARK),
        (-0.10, -0.42, 1.66, 0.10, -0.22, 1.74, LAMP),
    ],
}

# How round the edges are: a bevel this wide, or a fifth of a box's thinnest side if that is less.
BEVEL = 0.012
WALL = '#5a5a64'
WALL_FOOT = '#3d3d46'
WALL_TOP = '#74747f'
DOOR_DEAD = '#3a2412'
SOIL = '#5c4326'
EARTH = '#9a7850'
EARTH_DARK = '#3f2c1a'
LEAF = '#5fae3f'
LEAF_DARK = '#3d7d2c'
GOLD = '#e0b83a'
GLASS = '#9fd0e8'
ARMY = '#6b7a3a'
ARMY_DARK = '#4a5628'
RED = '#b5483c'
GREEN = '#4f9a5a'
CREAM = '#e8e2d2'
ORANGE = '#d77a2f'
PAPER = '#f4f1e6'
BOOK = '#7a4fa0'
VEST = '#23262d'
STRAW = '#e2cd8c'


def recolour(boxes, swap):
    """The same boxes with some colours changed for others."""
    return [box[:6] + (swap.get(box[6], box[6]),) + box[7:] for box in boxes]


# What a shop sells, each a way of filling a stretch of shelf from x to x + width at height z:
# a row of tins, a few bottles with their necks, packets standing on end, loaves, a crate of fruit.
GOODS_DEPTH = (-0.15, 0.15)
TIN, JAR, LABEL = '#c9ccd2', '#b06a2c', '#f2efe6'
PRODUCE = ['#d8402f', '#f0a030', '#e8d040', '#7ab648', '#8a3fa0']
PACKET = ['#e25555', '#3f7dff', '#f2c230', '#3fb6a8', '#f08a3c', '#9b6cd8']


def tins(x, z, width, dice):
    colour, out = dice.choice(PACKET), []
    for row, y in enumerate((-0.13, 0.01)):
        for k in range(int(width / 0.09)):
            x0 = x + k * 0.09 + 0.01
            out += [(x0, y, z, x0 + 0.075, y + 0.13, z + 0.12, colour, 0.03, 3), (x0 + 0.005, y + 0.005, z + 0.12, x0 + 0.07, y + 0.125, z + 0.13, TIN, 0.01)]
    return out


def bottles(x, z, width, dice):
    out = []
    for k in range(int(width / 0.10)):
        x0, colour = x + k * 0.10 + 0.015, dice.choice([LEAF_DARK, JAR, '#3a6fb0', '#e8e4d0'])
        tall = 0.13 + dice.random() * 0.04
        out += [(x0, -0.05, z, x0 + 0.07, 0.02, z + tall, colour, 0.03, 3), (x0 + 0.022, -0.028, z + tall, x0 + 0.048, -0.002, z + tall + 0.06, colour, 0.01, 2),
                (x0 + 0.02, -0.03, z + tall + 0.055, x0 + 0.05, 0.0, z + tall + 0.075, DARK, 0.005)]
    return out


def packets(x, z, width, dice):
    out, at = [], x + 0.01
    while at + 0.06 < x + width:
        thick, tall = 0.06 + dice.random() * 0.06, 0.18 + dice.random() * 0.08
        out += [(at, GOODS_DEPTH[0], z, at + thick, GOODS_DEPTH[1], z + tall, dice.choice(PACKET), 0.008),
                (at + thick * 0.2, GOODS_DEPTH[0] - 0.003, z + tall * 0.35, at + thick * 0.8, GOODS_DEPTH[0] + 0.01, z + tall * 0.75, LABEL, 0.0)]
        at += thick + 0.012
    return out


def loaves(x, z, width, dice):
    return [(x + k * 0.19 + 0.01, -0.11 + (k % 2) * 0.03, z, x + k * 0.19 + 0.17, 0.09 + (k % 2) * 0.03, z + 0.09 + dice.random() * 0.03, dice.choice(['#c98a48', '#a8682c', '#e0b070']), 0.04, 3)
            for k in range(int(width / 0.19))]


def crate(x, z, width, dice):
    out = [(x + 0.01, GOODS_DEPTH[0], z, x + width - 0.01, GOODS_DEPTH[1], z + 0.07, WOOD_LIGHT, 0.006), (x + 0.03, GOODS_DEPTH[0] + 0.02, z + 0.05, x + width - 0.03, GOODS_DEPTH[1] - 0.02, z + 0.072, DARK, 0.0)]
    colour = dice.choice(PRODUCE)
    for k in range(int((width - 0.04) / 0.075)):
        for row, y in enumerate((-0.11, -0.02, 0.06)):
            lift = dice.random() * 0.02
            out.append((x + 0.03 + k * 0.075, y, z + 0.05 + lift, x + 0.095 + k * 0.075, y + 0.065, z + 0.115 + lift, colour if dice.random() < 0.8 else dice.choice(PRODUCE), 0.03, 3))
    return out


def stocked(frame, seed, gaps=0.06):
    """A shelf's frame with its three boards filled: each board a few stretches of goods, with a gap here and there."""
    dice, out = random.Random(seed), list(frame)
    for z in (0.14, 0.46, 0.78):
        x = -0.40
        while x < 0.36:
            width = min(dice.choice([0.2, 0.28, 0.38]), 0.40 - x)
            if width >= 0.18 and dice.random() > gaps: out += dice.choice([tins, bottles, packets, loaves, crate])(x, z, width, dice)
            x += width + 0.02
    return out


def variants():
    """Every model to build: the furniture in its variants, the lamp, and the figure's parts."""
    base = PROPS
    desk = base['prop-desk'][:5]
    out = {
        'prop-bed-a': base['prop-bed'],
        'prop-bed-b': recolour(base['prop-bed'], {BLANKET: RED}),
        'prop-bed-c': recolour(base['prop-bed'], {BLANKET: GREEN, WOOD: WOOD_LIGHT}) + [(-0.30, -0.10, 0.32, 0.30, 0.02, 0.34, CREAM)],
        'prop-ward-a': base['prop-ward'],
        'prop-ward-b': recolour(base['prop-ward'], {MEDIC: BLANKET}),
        'prop-fridge-a': base['prop-fridge'],
        'prop-fridge-b': recolour(base['prop-fridge'], {FRIDGE: CREAM}),
        'prop-fridge-c': recolour(base['prop-fridge'], {FRIDGE: STEEL, STEEL: DARK}) + [(-0.24, -0.20, 0.90, 0.10, 0.10, 0.98, WOOD_LIGHT)],
        'prop-desk-a': base['prop-desk'],
        # A laptop and a spread of papers.
        'prop-desk-b': desk + [(-0.30, -0.06, 0.44, 0.02, 0.18, 0.46, DARK), (-0.30, 0.16, 0.44, 0.02, 0.19, 0.64, DARK),
                               (0.10, -0.20, 0.44, 0.34, 0.02, 0.45, PAPER), (0.16, 0.06, 0.44, 0.38, 0.24, 0.455, PAPER)],
        # A lamp and a pile of books.
        'prop-desk-c': desk + [(-0.34, 0.10, 0.44, -0.22, 0.22, 0.47, DARK), (-0.29, 0.15, 0.47, -0.27, 0.17, 0.70, DARK),
                               (-0.36, 0.02, 0.68, -0.20, 0.20, 0.74, LAMP), (0.10, -0.10, 0.44, 0.34, 0.08, 0.49, BOOK),
                               (0.12, -0.08, 0.49, 0.32, 0.06, 0.53, RED), (0.14, -0.07, 0.53, 0.30, 0.05, 0.56, GREEN)],
        'prop-counter-a': base['prop-counter'],
        # A counter with its till; one with a basket of fruit and a jar beside the till, one with bread and bottles.
        'prop-counter-b': recolour(base['prop-counter'], {WOOD: STEEL}) + crate(-0.44, 0.52, 0.3, random.Random(11)) + [(-0.08, -0.06, 0.52, 0.02, 0.04, 0.64, JAR, 0.03, 3), (-0.08, -0.06, 0.64, 0.02, 0.04, 0.66, DARK, 0.01)],
        'prop-counter-c': base['prop-counter'] + loaves(-0.44, 0.52, 0.4, random.Random(12)) + bottles(-0.06, 0.52, 0.2, random.Random(13)),
        # The shop's shelves: the same frame in steel or wood, each stocked its own way.
        'prop-shelf-a': stocked(base['prop-shelf'][:5], 1),
        'prop-shelf-b': stocked(base['prop-shelf'][:5], 2),
        'prop-shelf-c': stocked(recolour(base['prop-shelf'][:5], {STEEL: WOOD}), 3),
        'prop-shelf-d': stocked(base['prop-shelf'][:5], 4, gaps=0.25),
        'prop-shelf-e': stocked(recolour(base['prop-shelf'][:5], {STEEL: WOOD}), 5),
        # A bank of three lockers: steel doors with vents and handles, a helmet left on top. Its back is to the north.
        'prop-locker-a': [(-0.46, -0.10, 0.00, 0.46, 0.24, 1.00, '#6f7c8a'), (-0.44, -0.115, 0.04, -0.16, -0.10, 0.96, '#8e9aa8', 0.0), (-0.14, -0.115, 0.04, 0.14, -0.10, 0.96, '#8e9aa8', 0.0), (0.16, -0.115, 0.04, 0.44, -0.10, 0.96, '#8e9aa8', 0.0),
                          (-0.38, -0.12, 0.78, -0.22, -0.115, 0.88, DARK, 0.0), (-0.08, -0.12, 0.78, 0.08, -0.115, 0.88, DARK, 0.0), (0.22, -0.12, 0.78, 0.38, -0.115, 0.88, DARK, 0.0),
                          (-0.20, -0.13, 0.48, -0.18, -0.115, 0.56, GOLD, 0.0), (0.10, -0.13, 0.48, 0.12, -0.115, 0.56, GOLD, 0.0), (0.40, -0.13, 0.48, 0.42, -0.115, 0.56, GOLD, 0.0),
                          (-0.30, -0.04, 1.00, -0.08, 0.16, 1.10, '#c8402f', 0.05, 2)],
        'prop-locker-b': [(-0.46, -0.10, 0.00, 0.46, 0.24, 1.00, '#4f6a8a'), (-0.44, -0.115, 0.04, -0.01, -0.10, 0.96, '#6585aa', 0.0), (0.01, -0.115, 0.04, 0.44, -0.10, 0.96, '#6585aa', 0.0),
                          (-0.34, -0.12, 0.78, -0.12, -0.115, 0.88, DARK, 0.0), (0.12, -0.12, 0.78, 0.34, -0.115, 0.88, DARK, 0.0), (-0.05, -0.13, 0.48, -0.03, -0.115, 0.56, GOLD, 0.0), (0.03, -0.13, 0.48, 0.05, -0.115, 0.56, GOLD, 0.0),
                          (0.10, -0.02, 1.00, 0.36, 0.18, 1.08, '#5d6b3a', 0.03, 2)],
        # An operating table: a pedestal, a padded top under a green sheet, a lamp on an arm over it, a trolley of instruments and a monitor beside.
        'prop-surgery-a': [(-0.10, -0.10, 0.00, 0.10, 0.10, 0.34, STEEL), (-0.22, -0.46, 0.34, 0.22, 0.46, 0.42, '#3a4048', 0.02), (-0.20, -0.40, 0.42, 0.20, 0.30, 0.47, '#4fae8c', 0.02, 2), (-0.14, 0.30, 0.42, 0.14, 0.44, 0.50, LINEN, 0.03, 2),
                           (0.36, 0.30, 0.00, 0.42, 0.36, 1.20, STEEL), (0.02, 0.30, 1.14, 0.42, 0.36, 1.20, STEEL), (-0.16, 0.14, 1.04, 0.16, 0.46, 1.14, '#e4e7ea', 0.04, 2), (-0.10, 0.20, 1.02, 0.10, 0.40, 1.04, LAMP, 0.0),
                           (-0.48, -0.30, 0.00, -0.30, -0.06, 0.40, STEEL), (-0.47, -0.29, 0.40, -0.31, -0.07, 0.42, '#e4e7ea', 0.0), (-0.44, -0.26, 0.42, -0.34, -0.22, 0.44, STEEL, 0.0), (-0.44, -0.18, 0.42, -0.36, -0.10, 0.45, '#c8402f', 0.01),
                           (-0.46, 0.16, 0.00, -0.42, 0.20, 0.80, STEEL), (-0.50, 0.08, 0.66, -0.34, 0.26, 0.86, DARK, 0.01), (-0.485, 0.075, 0.69, -0.355, 0.08, 0.83, '#5fd08a', 0.0)],
        # What is left of furniture once it is broken: boards lying across each other, a snapped leg, splinters, a torn cushion.
        'prop-debris-a': [(-0.40, -0.10, 0.00, 0.30, 0.02, 0.05, WOOD), (-0.20, -0.34, 0.03, -0.08, 0.36, 0.08, WOOD_LIGHT), (0.02, -0.30, 0.05, 0.34, -0.20, 0.10, WOOD),
                          (0.10, 0.06, 0.00, 0.20, 0.16, 0.26, WOOD_LIGHT), (0.22, 0.14, 0.00, 0.42, 0.34, 0.07, '#8a8f99', 0.03, 2), (-0.38, 0.18, 0.00, -0.22, 0.32, 0.09, '#6f7f96', 0.04, 2),
                          (-0.06, 0.24, 0.00, 0.02, 0.40, 0.03, DARK), (0.30, -0.08, 0.00, 0.38, 0.00, 0.04, DARK), (-0.32, -0.36, 0.00, -0.24, -0.22, 0.04, WOOD)],
        # A poor home's bed is a bunk: two berths on four posts, a ladder up the side, a bag on the top one.
        'prop-bunk-a': [(-0.40, -0.45, 0.10, 0.40, 0.45, 0.18, WOOD), (-0.36, -0.42, 0.18, 0.36, 0.42, 0.25, LINEN), (-0.37, -0.43, 0.25, 0.37, 0.10, 0.28, '#6f7f96'),
                        (-0.40, -0.45, 0.66, 0.40, 0.45, 0.72, WOOD), (-0.36, -0.42, 0.72, 0.36, 0.42, 0.78, LINEN), (-0.20, -0.30, 0.78, 0.20, 0.00, 0.88, '#5d6b3a', 0.03, 2),
                        (-0.42, -0.47, 0.0, -0.36, -0.41, 0.90, WOOD), (0.36, -0.47, 0.0, 0.42, -0.41, 0.90, WOOD), (-0.42, 0.41, 0.0, -0.36, 0.47, 0.90, WOOD), (0.36, 0.41, 0.0, 0.42, 0.47, 0.90, WOOD),
                        (0.42, -0.10, 0.0, 0.45, -0.07, 0.72, STEEL), (0.42, 0.10, 0.0, 0.45, 0.13, 0.72, STEEL), (0.42, -0.10, 0.22, 0.45, 0.13, 0.25, STEEL), (0.42, -0.10, 0.44, 0.45, 0.13, 0.47, STEEL)],
        'prop-bunk-b': [(-0.40, -0.45, 0.10, 0.40, 0.45, 0.18, STEEL), (-0.36, -0.42, 0.18, 0.36, 0.42, 0.25, LINEN), (-0.37, -0.43, 0.25, 0.37, 0.10, 0.28, '#8a5a4a'),
                        (-0.40, -0.45, 0.66, 0.40, 0.45, 0.72, STEEL), (-0.36, -0.42, 0.72, 0.36, 0.42, 0.78, LINEN), (-0.37, -0.43, 0.78, 0.37, 0.05, 0.81, '#8a5a4a'),
                        (-0.42, -0.47, 0.0, -0.38, -0.43, 0.90, STEEL), (0.38, -0.47, 0.0, 0.42, -0.43, 0.90, STEEL), (-0.42, 0.43, 0.0, -0.38, 0.47, 0.90, STEEL), (0.38, 0.43, 0.0, 0.42, 0.47, 0.90, STEEL)],
        # A rich home's bed: a wide frame, a padded headboard, two pillows, a throw across the foot, a table with a lamp.
        'prop-divan-a': [(-0.46, -0.46, 0.00, 0.46, 0.46, 0.16, '#4a3020'), (-0.44, -0.44, 0.16, 0.44, 0.40, 0.29, LINEN, 0.03, 2), (-0.45, -0.45, 0.29, 0.45, 0.12, 0.33, '#7a2f48'),
                         (-0.45, -0.45, 0.33, 0.45, -0.28, 0.36, GOLD), (-0.38, 0.18, 0.29, -0.04, 0.38, 0.37, PAPER, 0.03, 2), (0.04, 0.18, 0.29, 0.38, 0.38, 0.37, PAPER, 0.03, 2),
                         (-0.48, 0.40, 0.00, 0.48, 0.48, 0.66, '#5a2238', 0.04, 2)],
        'prop-divan-b': [(-0.46, -0.46, 0.00, 0.46, 0.46, 0.16, WOOD_LIGHT), (-0.44, -0.44, 0.16, 0.44, 0.40, 0.29, LINEN, 0.03, 2), (-0.45, -0.45, 0.29, 0.45, 0.12, 0.33, '#2f5f6a'),
                         (-0.45, -0.45, 0.33, 0.45, -0.28, 0.36, CREAM), (-0.38, 0.18, 0.29, -0.04, 0.38, 0.37, PAPER, 0.03, 2), (0.04, 0.18, 0.29, 0.38, 0.38, 0.37, PAPER, 0.03, 2),
                         (-0.48, 0.40, 0.00, 0.48, 0.48, 0.70, WOOD, 0.03, 2)],
        # A sofa: a seat, a back, two arms, cushions. Its back is to the north, like a bed's head.
        'prop-sofa-a': [(-0.44, -0.20, 0.06, 0.44, 0.30, 0.24, '#4d6fa8', 0.04, 2), (-0.44, 0.18, 0.06, 0.44, 0.34, 0.52, '#4d6fa8', 0.05, 2),
                        (-0.48, -0.22, 0.06, -0.38, 0.34, 0.38, '#3f5c8c', 0.04, 2), (0.38, -0.22, 0.06, 0.48, 0.34, 0.38, '#3f5c8c', 0.04, 2),
                        (-0.36, -0.16, 0.24, -0.02, 0.18, 0.30, '#6485bd', 0.03, 2), (0.02, -0.16, 0.24, 0.36, 0.18, 0.30, '#6485bd', 0.03, 2), (0.14, 0.02, 0.30, 0.34, 0.20, 0.44, GOLD, 0.04, 2),
                        (-0.44, -0.18, 0.0, -0.40, -0.14, 0.06, DARK), (0.40, -0.18, 0.0, 0.44, -0.14, 0.06, DARK)],
        'prop-sofa-b': [(-0.44, -0.20, 0.06, 0.44, 0.30, 0.24, '#8a5a4a', 0.04, 2), (-0.44, 0.18, 0.06, 0.44, 0.34, 0.50, '#8a5a4a', 0.05, 2),
                        (-0.48, -0.22, 0.06, -0.38, 0.34, 0.36, '#6f4638', 0.04, 2), (0.38, -0.22, 0.06, 0.48, 0.34, 0.36, '#6f4638', 0.04, 2),
                        (-0.36, -0.16, 0.24, 0.36, 0.18, 0.30, '#a06c58', 0.03, 2), (-0.34, 0.02, 0.30, -0.14, 0.20, 0.44, CREAM, 0.04, 2)],
        # A television on its stand, the screen to the south.
        'prop-tv-a': [(-0.40, -0.12, 0.00, 0.40, 0.16, 0.26, WOOD), (-0.36, -0.13, 0.04, -0.02, -0.11, 0.22, WOOD_LIGHT, 0.0), (0.02, -0.13, 0.04, 0.36, -0.11, 0.22, WOOD_LIGHT, 0.0),
                      (-0.06, -0.02, 0.26, 0.06, 0.08, 0.30, DARK), (-0.36, 0.00, 0.30, 0.36, 0.05, 0.72, DARK, 0.01), (-0.33, -0.012, 0.33, 0.33, 0.0, 0.69, '#6fb6e8', 0.0)],
        # A wardrobe: two doors, their handles, a case on top.
        'prop-wardrobe-a': [(-0.42, -0.14, 0.00, 0.42, 0.26, 0.94, WOOD), (-0.40, -0.155, 0.04, -0.01, -0.14, 0.90, WOOD_LIGHT, 0.0), (0.01, -0.155, 0.04, 0.40, -0.14, 0.90, WOOD_LIGHT, 0.0),
                            (-0.06, -0.17, 0.44, -0.04, -0.155, 0.54, GOLD, 0.0), (0.04, -0.17, 0.44, 0.06, -0.155, 0.54, GOLD, 0.0), (-0.30, -0.08, 0.94, 0.20, 0.20, 1.06, '#6a4a3a', 0.02)],
        # A plant in a pot, tall and bushy.
        'prop-plant-a': [(-0.14, -0.14, 0.00, 0.14, 0.14, 0.22, '#b5653c', 0.03, 2), (-0.11, -0.11, 0.20, 0.11, 0.11, 0.24, SOIL, 0.0), (-0.02, -0.02, 0.22, 0.02, 0.02, 0.50, LEAF_DARK),
                         (-0.20, -0.18, 0.42, 0.18, 0.20, 0.70, LEAF, 0.08, 2), (-0.12, -0.14, 0.64, 0.16, 0.12, 0.92, LEAF_DARK, 0.08, 2), (-0.06, -0.04, 0.86, 0.08, 0.08, 1.02, LEAF, 0.05, 2)],
        'prop-plant-b': [(-0.16, -0.16, 0.00, 0.16, 0.16, 0.18, CREAM, 0.03, 2), (-0.12, -0.12, 0.16, 0.12, 0.12, 0.20, SOIL, 0.0),
                         (-0.03, -0.20, 0.18, 0.03, -0.02, 0.62, LEAF, 0.02), (-0.20, -0.03, 0.18, -0.02, 0.03, 0.54, LEAF_DARK, 0.02), (0.02, -0.03, 0.18, 0.20, 0.03, 0.70, LEAF, 0.02), (-0.03, 0.02, 0.18, 0.03, 0.20, 0.48, LEAF_DARK, 0.02)],
        # The office's machines. A copier: a body with paper drawers, a lid, a panel, a tray with a sheaf in it.
        'prop-copier-a': [(-0.34, -0.26, 0.00, 0.34, 0.26, 0.56, '#d5d8dc'), (-0.30, -0.27, 0.06, 0.30, -0.26, 0.20, '#aeb3ba', 0.0), (-0.30, -0.27, 0.24, 0.30, -0.26, 0.38, '#aeb3ba', 0.0),
                          (-0.36, -0.28, 0.56, 0.36, 0.28, 0.64, '#8f959d', 0.02), (0.12, -0.24, 0.64, 0.32, -0.10, 0.67, DARK, 0.0), (0.16, -0.21, 0.67, 0.22, -0.15, 0.68, '#5fd08a', 0.0),
                          (-0.50, -0.14, 0.34, -0.34, 0.14, 0.37, '#aeb3ba', 0.0), (-0.48, -0.11, 0.37, -0.36, 0.11, 0.39, PAPER, 0.0)],
        # A vending machine: a tall case, a lit window of cans in rows, a slot and a hatch.
        'prop-vending-a': [(-0.38, -0.24, 0.00, 0.38, 0.26, 1.02, '#c23a34', 0.02), (-0.32, -0.25, 0.36, 0.14, -0.24, 0.94, '#1c2430', 0.0),
                           (-0.28, -0.255, 0.80, -0.20, -0.25, 0.90, '#f2c230', 0.0), (-0.16, -0.255, 0.80, -0.08, -0.25, 0.90, '#3f7dff', 0.0), (-0.04, -0.255, 0.80, 0.04, -0.25, 0.90, '#3fb6a8', 0.0),
                           (-0.28, -0.255, 0.62, -0.20, -0.25, 0.72, '#f08a3c', 0.0), (-0.16, -0.255, 0.62, -0.08, -0.25, 0.72, '#e25555', 0.0), (-0.04, -0.255, 0.62, 0.04, -0.25, 0.72, '#f2c230', 0.0),
                           (-0.28, -0.255, 0.44, -0.20, -0.25, 0.54, '#3f7dff', 0.0), (-0.16, -0.255, 0.44, -0.08, -0.25, 0.54, '#9b6cd8', 0.0), (-0.04, -0.255, 0.44, 0.04, -0.25, 0.54, '#e25555', 0.0),
                           (0.20, -0.25, 0.56, 0.32, -0.24, 0.78, '#e8e4d0', 0.0), (-0.30, -0.25, 0.10, 0.12, -0.24, 0.26, DARK, 0.0)],
        # A water cooler: a stand, a tap, and the bottle upside down on top.
        'prop-cooler-a': [(-0.15, -0.15, 0.00, 0.15, 0.15, 0.62, '#e4e7ea', 0.02), (-0.06, -0.17, 0.40, 0.06, -0.15, 0.48, DARK, 0.0), (-0.04, -0.19, 0.42, -0.01, -0.17, 0.45, '#3f7dff', 0.0), (0.01, -0.19, 0.42, 0.04, -0.17, 0.45, '#e25555', 0.0),
                          (-0.09, -0.09, 0.62, 0.09, 0.09, 0.68, '#9fd0e8', 0.02, 2), (-0.14, -0.14, 0.68, 0.14, 0.14, 1.00, '#9fd0e8', 0.06, 3)],
        # A café's or a restaurant's table: a top on a foot, with a stool either side; and one laid for a meal.
        'prop-table-a': [(-0.30, -0.30, 0.36, 0.30, 0.30, 0.42, WOOD_LIGHT), (-0.05, -0.05, 0.0, 0.05, 0.05, 0.36, DARK),
                         (-0.16, -0.16, 0.0, 0.16, 0.16, 0.04, DARK), (-0.46, -0.10, 0.0, -0.34, 0.10, 0.24, WOOD),
                         (0.34, -0.10, 0.0, 0.46, 0.10, 0.24, WOOD)],
        'prop-table-b': [(-0.32, -0.32, 0.36, 0.32, 0.32, 0.42, CREAM), (-0.05, -0.05, 0.0, 0.05, 0.05, 0.36, DARK),
                         (-0.16, -0.16, 0.0, 0.16, 0.16, 0.04, DARK), (-0.46, -0.10, 0.0, -0.34, 0.10, 0.24, WOOD),
                         (0.34, -0.10, 0.0, 0.46, 0.10, 0.24, WOOD), (-0.20, -0.08, 0.42, -0.06, 0.06, 0.44, PAPER),
                         (0.06, -0.08, 0.42, 0.20, 0.06, 0.44, PAPER), (-0.03, -0.03, 0.42, 0.03, 0.03, 0.52, RED)],
        # A kitchen's range: a steel body, an oven door, burners, and a pot on.
        'prop-stove-a': [(-0.42, -0.30, 0.0, 0.42, 0.30, 0.50, STEEL), (-0.34, -0.31, 0.10, 0.34, -0.29, 0.38, DARK),
                         (-0.30, -0.14, 0.50, -0.06, 0.10, 0.52, DARK), (0.06, -0.14, 0.50, 0.30, 0.10, 0.52, DARK),
                         (0.08, -0.12, 0.52, 0.28, 0.08, 0.68, WALL_FOOT), (-0.42, 0.24, 0.50, 0.42, 0.30, 0.72, STEEL)],
        # A cell's length of a holding cell's bars, along the north edge of its cell: two rails and the bars between.
        'cell-bars': [(-0.5, 0.45, 0.0, 0.5, 0.5, 0.05, DARK, 0.0), (-0.5, 0.45, 0.90, 0.5, 0.5, 0.96, DARK, 0.0)]
        + [(x - 0.015, 0.46, 0.05, x + 0.015, 0.49, 0.90, STEEL, 0.0) for x in (-0.45, -0.27, -0.09, 0.09, 0.27, 0.45)],
        # The gate in those bars, along the same edge: a heavier frame, bars closer set, and a brass lock plate by the latch.
        'cell-gate': [(-0.5, 0.44, 0.0, 0.5, 0.5, 0.07, STEEL, 0.0), (-0.5, 0.44, 0.88, 0.5, 0.5, 0.96, STEEL, 0.0),
                      (-0.5, 0.44, 0.0, -0.44, 0.5, 0.96, STEEL, 0.0), (0.44, 0.44, 0.0, 0.5, 0.5, 0.96, STEEL, 0.0),
                      (0.30, 0.42, 0.40, 0.44, 0.52, 0.58, RACK, 0.0)]
        + [(x - 0.015, 0.46, 0.07, x + 0.015, 0.49, 0.88, DARK, 0.0) for x in (-0.33, -0.22, -0.11, 0.0, 0.11, 0.22)],
        # The armory's racks. Pistols: a blue board with two rows of handguns on pegs and boxes of rounds on the shelf below.
        'prop-rack-a': [(-0.46, 0.10, 0.00, 0.46, 0.20, 1.00, '#3f5c8c'), (-0.46, -0.20, 0.00, 0.46, 0.20, 0.12, '#2f4568'), (-0.46, -0.10, 0.44, 0.46, 0.10, 0.48, '#2f4568')]
                       + [box for x in (-0.34, -0.12, 0.10, 0.32) for z in (0.58, 0.80) for box in ((x - 0.07, 0.06, z, x + 0.07, 0.10, z + 0.05, DARK, 0.0), (x + 0.02, 0.06, z - 0.08, x + 0.06, 0.10, z, DARK, 0.0))]
                       + [(-0.36, -0.12, 0.12, -0.16, 0.06, 0.24, '#5f86c8', 0.01), (-0.08, -0.12, 0.12, 0.12, 0.06, 0.22, '#e8e4d0', 0.01), (0.20, -0.12, 0.12, 0.38, 0.06, 0.26, '#5f86c8', 0.01)],
        # Shotguns: an orange-brown board with long guns stood in it, wooden stocks down, and red boxes of shells.
        'prop-shotrack-a': [(-0.46, 0.10, 0.00, 0.46, 0.20, 1.00, '#b5622a'), (-0.46, -0.20, 0.00, 0.46, 0.20, 0.12, '#8a4a20'), (-0.46, -0.06, 0.62, 0.46, 0.10, 0.66, '#8a4a20')]
                           + [box for x in (-0.30, -0.10, 0.10, 0.30) for box in ((x - 0.025, -0.02, 0.12, x + 0.025, 0.08, 0.40, WOOD_LIGHT, 0.01), (x - 0.018, 0.00, 0.40, x + 0.018, 0.06, 0.94, DARK, 0.005))]
                           + [(-0.42, -0.16, 0.12, -0.36, -0.06, 0.20, '#c8402f', 0.01), (0.36, -0.16, 0.12, 0.42, -0.06, 0.20, '#c8402f', 0.01)],
        'street-lamp': base['street-lamp'] + [(-0.14, -0.14, 0.10, 0.14, 0.14, 0.16, DARK)],
        # A wall block: a dark footing, the wall, a lighter coping on top. A unit cell, a unit high.
        'wall': [(-0.5, -0.5, 0.0, 0.5, 0.5, 1.0, WALL, 0.0), (-0.52, -0.52, 0.0, 0.52, 0.52, 0.14, WALL_FOOT, 0.02),
                 (-0.53, -0.53, 0.88, 0.53, 0.53, 1.0, WALL_TOP, 0.03), (-0.505, -0.505, 0.42, 0.505, 0.505, 0.45, WALL_FOOT, 0.0),
                 (-0.505, -0.505, 0.66, 0.505, 0.505, 0.69, WALL_FOOT, 0.0)],
        # A wall holed through: the footing left standing in stumps, and the rubble of the rest.
        'wall-broken': [(-0.52, -0.52, 0.0, -0.20, 0.52, 0.16, WALL_FOOT, 0.03), (0.24, -0.52, 0.0, 0.52, 0.52, 0.22, WALL_FOOT, 0.03),
                        (-0.50, -0.50, 0.16, -0.30, -0.10, 0.48, WALL, 0.04), (0.30, 0.10, 0.22, 0.50, 0.50, 0.40, WALL, 0.04),
                        (-0.12, -0.30, 0.0, 0.14, -0.06, 0.16, WALL, 0.05), (-0.02, 0.12, 0.0, 0.20, 0.36, 0.11, WALL_TOP, 0.04),
                        (-0.34, 0.20, 0.0, -0.16, 0.38, 0.09, WALL, 0.03), (0.02, -0.02, 0.0, 0.12, 0.08, 0.07, WALL_TOP, 0.02),
                        (0.14, -0.44, 0.0, 0.22, -0.36, 0.06, WALL_FOOT, 0.02)],
        # A door: hung at x 0, a unit wide and high; two sunk panels a side and a handle.
        'door': [(0.0, -0.07, 0.0, 1.0, 0.07, 1.0, WOOD, 0.015), (0.10, -0.085, 0.10, 0.46, 0.085, 0.90, WOOD_LIGHT, 0.01),
                 (0.54, -0.085, 0.10, 0.90, 0.085, 0.90, WOOD_LIGHT, 0.01), (0.80, -0.13, 0.44, 0.87, 0.13, 0.54, STEEL, 0.015)],
        # A door pounded or burnt through: a splintered stump on its hinges and planks on the floor.
        'door-broken': [(0.0, -0.07, 0.0, 0.22, 0.07, 0.62, DOOR_DEAD, 0.01), (0.22, -0.06, 0.0, 0.34, 0.06, 0.30, DOOR_DEAD, 0.01),
                        (0.30, -0.42, 0.0, 0.92, -0.26, 0.05, WOOD, 0.01), (0.42, 0.14, 0.0, 0.86, 0.30, 0.05, DOOR_DEAD, 0.01),
                        (0.60, -0.14, 0.0, 0.78, 0.06, 0.04, WOOD_LIGHT, 0.01), (0.36, -0.20, 0.05, 0.50, -0.10, 0.09, WOOD_LIGHT, 0.01)],
        # Crops, from a seeded mound to a ripe plant. Thousands stand in the fields, so their
        # edges are left sharp: every triangle counts.
        'crop-seed': [(-0.22, -0.22, 0.0, 0.22, 0.22, 0.05, SOIL, 0.0), (-0.04, -0.04, 0.05, 0.04, 0.04, 0.09, LEAF, 0.0)],
        'crop-sprout': [(-0.22, -0.22, 0.0, 0.22, 0.22, 0.05, SOIL, 0.0), (-0.03, -0.03, 0.05, 0.03, 0.03, 0.24, LEAF, 0.0),
                        (-0.14, -0.03, 0.16, 0.14, 0.03, 0.20, LEAF, 0.0)],
        'crop-grown': [(-0.22, -0.22, 0.0, 0.22, 0.22, 0.05, SOIL, 0.0), (-0.035, -0.035, 0.05, 0.035, 0.035, 0.52, LEAF_DARK, 0.0),
                       (-0.22, -0.04, 0.22, 0.22, 0.04, 0.27, LEAF, 0.0), (-0.04, -0.20, 0.36, 0.04, 0.20, 0.41, LEAF, 0.0)],
        'crop-ripe': [(-0.22, -0.22, 0.0, 0.22, 0.22, 0.05, SOIL, 0.0), (-0.035, -0.035, 0.05, 0.035, 0.035, 0.62, LEAF_DARK, 0.0),
                      (-0.22, -0.04, 0.22, 0.22, 0.04, 0.27, LEAF, 0.0), (-0.04, -0.20, 0.38, 0.04, 0.20, 0.43, LEAF, 0.0),
                      (-0.08, -0.08, 0.56, 0.08, 0.08, 0.84, GOLD, 0.0)],
        # A tuft of grass: a few blades of different heights.
        'grass': [(-0.20, -0.04, 0.0, -0.14, 0.02, 0.16, LEAF, 0.0), (-0.02, 0.10, 0.0, 0.04, 0.16, 0.22, LEAF_DARK, 0.0),
                  (0.14, -0.14, 0.0, 0.20, -0.08, 0.13, LEAF, 0.0), (0.02, -0.02, 0.0, 0.07, 0.03, 0.10, LEAF_DARK, 0.0)],
        # A park's tree and bench.
        'tree': [(-0.10, -0.10, 0.0, 0.10, 0.10, 0.70, WOOD, 0.03), (-0.46, -0.46, 0.60, 0.46, 0.46, 1.20, LEAF_DARK, 0.16),
                 (-0.34, -0.34, 1.10, 0.34, 0.34, 1.60, LEAF, 0.14), (-0.20, -0.20, 1.52, 0.20, 0.20, 1.86, LEAF, 0.1)],
        'bench': [(-0.42, -0.14, 0.20, 0.42, 0.14, 0.25, WOOD_LIGHT), (-0.42, 0.10, 0.25, 0.42, 0.14, 0.50, WOOD_LIGHT),
                  (-0.38, -0.12, 0.0, -0.32, 0.12, 0.20, DARK), (0.32, -0.12, 0.0, 0.38, 0.12, 0.20, DARK)],
        # A burnt field being brought back: heaps of new earth tipped on it, and then that earth ploughed into ridges.
        'soil-dirt': [(-0.34, -0.30, 0.0, 0.02, 0.06, 0.10, EARTH, 0.04), (-0.04, -0.10, 0.0, 0.36, 0.30, 0.14, EARTH, 0.05),
                      (-0.22, 0.08, 0.0, 0.10, 0.38, 0.08, EARTH_DARK, 0.03), (0.10, -0.38, 0.0, 0.34, -0.14, 0.07, EARTH_DARK, 0.03)],
        'soil-plowed': [(-0.42, -0.48, 0.0, -0.22, 0.48, 0.07, EARTH_DARK, 0.03), (-0.10, -0.48, 0.0, 0.10, 0.48, 0.07, EARTH_DARK, 0.03),
                        (0.22, -0.48, 0.0, 0.42, 0.48, 0.07, EARTH_DARK, 0.03)],
        # A field's scarecrow: a post and a crossbar in an old red shirt, straw at the cuffs and the waist, a sack for a
        # head and a hat on it.
        'scarecrow': [(-0.03, -0.03, 0.0, 0.03, 0.03, 1.0, WOOD), (-0.42, -0.025, 0.74, 0.42, 0.025, 0.79, WOOD),
                      (-0.14, -0.07, 0.48, 0.14, 0.07, 0.86, RED, 0.02),
                      (-0.36, -0.05, 0.70, -0.14, 0.05, 0.83, RED, 0.02), (0.14, -0.05, 0.70, 0.36, 0.05, 0.83, RED, 0.02),
                      (-0.44, -0.035, 0.72, -0.36, 0.035, 0.81, GOLD), (0.36, -0.035, 0.72, 0.44, 0.035, 0.81, GOLD),
                      (-0.12, -0.06, 0.40, 0.12, 0.06, 0.48, GOLD),
                      (-0.10, -0.10, 0.88, 0.10, 0.10, 1.08, WOOD_LIGHT, 0.03),
                      (-0.17, -0.17, 1.07, 0.17, 0.17, 1.10, DARK), (-0.10, -0.10, 1.10, 0.10, 0.10, 1.22, DARK, 0.02)],
        # What stands on a roof. A house's chimney: a brick stack, a collar and a dark pot.
        'roof-chimney': [(-0.20, -0.20, 0.0, 0.20, 0.20, 0.62, RED, 0.02), (-0.24, -0.24, 0.62, 0.24, 0.24, 0.70, CREAM, 0.02),
                         (-0.12, -0.12, 0.70, 0.12, 0.12, 0.84, DARK, 0.02)],
        # A ventilation unit: a steel cabinet on feet, a dark fan grille in its top and louvres down its front.
        'roof-vent': [(-0.40, -0.30, 0.0, -0.30, 0.30, 0.08, DARK), (0.30, -0.30, 0.0, 0.40, 0.30, 0.08, DARK),
                      (-0.44, -0.34, 0.08, 0.44, 0.34, 0.52, WARD, 0.03),
                      (-0.28, -0.24, 0.52, 0.28, 0.24, 0.55, DARK), (-0.06, -0.06, 0.55, 0.06, 0.06, 0.58, STEEL),
                      (-0.34, -0.36, 0.16, 0.34, -0.34, 0.20, STEEL), (-0.34, -0.36, 0.26, 0.34, -0.34, 0.30, STEEL),
                      (-0.34, -0.36, 0.36, 0.34, -0.34, 0.40, STEEL)],
        # A run of pipes: two along the roof on stands, one turned up at its end to a valve.
        'roof-pipes': [(-0.40, -0.16, 0.0, -0.32, 0.16, 0.12, DARK), (0.32, -0.16, 0.0, 0.40, 0.16, 0.12, DARK),
                       (-0.48, -0.14, 0.12, 0.48, -0.04, 0.22, STEEL, 0.03, 2), (-0.48, 0.04, 0.12, 0.48, 0.14, 0.22, ORANGE, 0.03, 2),
                       (0.38, 0.04, 0.12, 0.48, 0.14, 0.50, ORANGE, 0.03, 2), (0.35, 0.01, 0.50, 0.51, 0.17, 0.56, RED, 0.02)],
        # A kitchen's extractor: a steel duct up out of the roof, bent over to a hooded mouth.
        'roof-duct': [(-0.16, -0.16, 0.0, 0.16, 0.16, 0.70, STEEL, 0.03), (-0.16, -0.46, 0.50, 0.16, -0.16, 0.70, STEEL, 0.03),
                      (-0.20, -0.50, 0.44, 0.20, -0.40, 0.76, DARK, 0.02), (-0.20, -0.20, 0.0, 0.20, 0.20, 0.06, DARK)],
        # A water tank: a round-shouldered drum on a steel frame, a lid on top and a pipe down one leg.
        'roof-tank': [(-0.34, -0.34, 0.0, -0.28, -0.28, 0.30, DARK), (0.28, -0.34, 0.0, 0.34, -0.28, 0.30, DARK),
                      (-0.34, 0.28, 0.0, -0.28, 0.34, 0.30, DARK), (0.28, 0.28, 0.0, 0.34, 0.34, 0.30, DARK),
                      (-0.38, -0.38, 0.30, 0.38, 0.38, 0.36, STEEL), (-0.34, -0.34, 0.36, 0.34, 0.34, 0.98, FRIDGE, 0.12, 3),
                      (-0.14, -0.14, 0.98, 0.14, 0.14, 1.03, STEEL, 0.02), (0.36, -0.04, 0.0, 0.42, 0.04, 0.60, STEEL, 0.02)],
        # A police barricade: two feet and a striped board, a cell wide.
        'barricade': [(-0.44, -0.16, 0.0, -0.36, 0.16, 0.08, DARK), (0.36, -0.16, 0.0, 0.44, 0.16, 0.08, DARK),
                      (-0.42, -0.03, 0.08, -0.38, 0.03, 0.62, STEEL), (0.38, -0.03, 0.08, 0.42, 0.03, 0.62, STEEL),
                      (-0.48, -0.035, 0.40, 0.48, 0.035, 0.60, PAPER), (-0.36, -0.04, 0.40, -0.18, 0.04, 0.60, RED),
                      (-0.04, -0.04, 0.40, 0.14, 0.04, 0.60, RED), (0.28, -0.04, 0.40, 0.46, 0.04, 0.60, RED),
                      (-0.48, -0.035, 0.16, 0.48, 0.035, 0.26, BLANKET)],
        # A wall block with a window through it: the footing, a sill, glass between two posts, the coping.
        # The glass runs along x; the game turns it to lie along its wall.
        'wall-window': [(-0.52, -0.52, 0.0, 0.52, 0.52, 0.14, WALL_FOOT, 0.02), (-0.5, -0.5, 0.14, 0.5, 0.5, 0.40, WALL, 0.0),
                        (-0.5, -0.5, 0.40, -0.36, 0.5, 0.88, WALL, 0.0), (0.36, -0.5, 0.40, 0.5, 0.5, 0.88, WALL, 0.0),
                        (-0.36, -0.10, 0.40, 0.36, 0.10, 0.88, GLASS, 0.0), (-0.02, -0.14, 0.40, 0.02, 0.14, 0.88, WALL_TOP, 0.0),
                        (-0.40, -0.16, 0.38, 0.40, 0.16, 0.42, WALL_TOP, 0.0), (-0.53, -0.53, 0.88, 0.53, 0.53, 1.0, WALL_TOP, 0.03)],
        # A broom, hanging from the hands that hold it: a long handle, a binding, and a wide head of bristles.
        'broom': [(-0.012, -0.012, -0.60, 0.012, 0.012, 0.0, WOOD_LIGHT, 0.004), (-0.17, -0.045, -0.62, 0.17, 0.045, -0.57, DARK, 0.008),
                  (-0.19, -0.06, -0.76, 0.19, 0.06, -0.61, GOLD, 0.012)],
        # A hammer, hanging from the shoulder of the arm that swings it: the handle out of the fist, the head at its end.
        'hammer': [(-0.012, -0.24, -0.285, 0.012, 0.03, -0.26, WOOD_LIGHT, 0.004), (-0.035, -0.30, -0.33, 0.035, -0.22, -0.215, STEEL, 0.01)],
        # Work in hand on a cell: two trestles with a plank across, a toolbox, a cone. They stand at its edges, clear of what is mended.
        'works-frame': [(-0.50, -0.48, 0.0, -0.46, -0.44, 0.34, WOOD_LIGHT, 0.0), (-0.22, -0.48, 0.0, -0.18, -0.44, 0.34, WOOD_LIGHT, 0.0), (-0.52, -0.50, 0.34, -0.16, -0.42, 0.38, WOOD, 0.0),
                        (0.18, -0.48, 0.0, 0.22, -0.44, 0.34, WOOD_LIGHT, 0.0), (0.46, -0.48, 0.0, 0.50, -0.44, 0.34, WOOD_LIGHT, 0.0), (0.16, -0.50, 0.34, 0.52, -0.42, 0.38, WOOD, 0.0),
                        (-0.54, -0.52, 0.38, 0.54, -0.40, 0.41, GOLD, 0.0), (0.30, 0.34, 0.0, 0.50, 0.46, 0.12, '#c8402f', 0.01), (0.36, 0.38, 0.12, 0.44, 0.42, 0.15, DARK, 0.0),
                        (-0.48, 0.34, 0.0, -0.34, 0.48, 0.03, DARK, 0.0), (-0.45, 0.37, 0.03, -0.37, 0.45, 0.22, ORANGE, 0.03, 2)],
        # New courses of a wall going up: a unit block of fresh brick, lighter than the old, with its mortar lines. Scaled to its height.
        'works-wall': [(-0.5, -0.5, 0.0, 0.5, 0.5, 1.0, '#8d8a94', 0.0), (-0.505, -0.505, 0.24, 0.505, 0.505, 0.27, '#5e5c66', 0.0), (-0.505, -0.505, 0.49, 0.505, 0.505, 0.52, '#5e5c66', 0.0),
                       (-0.505, -0.505, 0.74, 0.505, 0.505, 0.77, '#5e5c66', 0.0), (-0.48, -0.48, 1.0, 0.48, 0.48, 1.03, '#b9b6bf', 0.0)],
        # A rifle, hanging from the hand that holds it: stock, body, magazine, barrel.
        'rifle': [(-0.022, -0.03, -0.12, 0.022, 0.05, 0.0, WOOD, 0.006), (-0.02, -0.022, -0.30, 0.02, 0.03, -0.10, DARK, 0.005),
                  (-0.014, 0.03, -0.24, 0.014, 0.085, -0.16, DARK, 0.004), (-0.01, -0.01, -0.44, 0.01, 0.012, -0.30, STEEL, 0.003),
                  (-0.006, -0.03, -0.20, 0.006, -0.02, -0.14, STEEL, 0.0)],
        # The army's vehicles, at their real size, nose towards +x.
        'truck': [(-1.5, -0.62, 0.32, 1.5, 0.62, 0.52, ARMY_DARK, 0.03), (-1.45, -0.6, 0.52, 0.55, 0.6, 1.30, ARMY, 0.08),
                  (0.62, -0.58, 0.52, 1.45, 0.58, 1.15, ARMY_DARK, 0.06), (1.0, -0.5, 0.80, 1.47, 0.5, 1.08, GLASS, 0.0),
                  (-1.2, -0.7, 0.0, -0.8, -0.5, 0.42, DARK, 0.08), (-1.2, 0.5, 0.0, -0.8, 0.7, 0.42, DARK, 0.08),
                  (-0.4, -0.7, 0.0, 0.0, -0.5, 0.42, DARK, 0.08), (-0.4, 0.5, 0.0, 0.0, 0.7, 0.42, DARK, 0.08),
                  (0.85, -0.7, 0.0, 1.25, -0.5, 0.42, DARK, 0.08), (0.85, 0.5, 0.0, 1.25, 0.7, 0.42, DARK, 0.08)],
        'tank': [(-1.5, -0.95, 0.0, 1.5, -0.55, 0.5, DARK, 0.1), (-1.5, 0.55, 0.0, 1.5, 0.95, 0.5, DARK, 0.1),
                 (-1.35, -0.6, 0.22, 1.35, 0.6, 0.72, ARMY, 0.08), (1.1, -0.55, 0.3, 1.6, 0.55, 0.62, ARMY_DARK, 0.1),
                 (-0.6, -0.5, 0.72, 0.5, 0.5, 1.12, ARMY_DARK, 0.1), (0.4, -0.09, 0.84, 2.1, 0.09, 1.0, ARMY_DARK, 0.03),
                 (2.0, -0.12, 0.81, 2.2, 0.12, 1.03, DARK, 0.02), (-0.3, -0.18, 1.12, 0.05, 0.18, 1.24, ARMY, 0.03)],
        'chopper': [(-0.9, -0.42, 0.25, 0.7, 0.42, 1.05, ARMY, 0.14), (0.6, -0.36, 0.3, 1.15, 0.36, 0.95, GLASS, 0.12),
                    (-2.4, -0.09, 0.62, -0.85, 0.09, 0.82, ARMY_DARK, 0.03), (-2.5, -0.03, 0.6, -2.2, 0.03, 1.25, ARMY_DARK, 0.02),
                    (-0.2, -0.12, 1.05, 0.2, 0.12, 1.22, DARK, 0.03), (-0.7, -0.55, 0.0, 0.6, -0.48, 0.06, DARK, 0.0),
                    (-0.7, 0.48, 0.0, 0.6, 0.55, 0.06, DARK, 0.0), (-0.4, -0.5, 0.06, -0.34, -0.42, 0.28, DARK, 0.0),
                    (0.3, -0.5, 0.06, 0.36, -0.42, 0.28, DARK, 0.0), (-0.4, 0.42, 0.06, -0.34, 0.5, 0.28, DARK, 0.0),
                    (0.3, 0.42, 0.06, 0.36, 0.5, 0.28, DARK, 0.0)],
        # The rotor, apart, to be spun: two blades across each other.
        'rotor': [(-2.0, -0.09, 0.0, 2.0, 0.09, 0.04, DARK, 0.0), (-0.09, -2.0, 0.0, 0.09, 2.0, 0.04, DARK, 0.0)],
        # A cell's length of barbed wire: two crossed posts and three strands with barbs on them.
        'wire': [(-0.46, -0.03, 0.0, -0.40, 0.03, 0.72, WOOD, 0.0), (0.40, -0.03, 0.0, 0.46, 0.03, 0.72, WOOD, 0.0),
                 (-0.5, -0.012, 0.18, 0.5, 0.012, 0.21, STEEL, 0.0), (-0.5, -0.012, 0.40, 0.5, 0.012, 0.43, STEEL, 0.0),
                 (-0.5, -0.012, 0.62, 0.5, 0.012, 0.65, STEEL, 0.0), (-0.22, -0.06, 0.16, -0.19, 0.06, 0.23, STEEL, 0.0),
                 (0.10, -0.06, 0.38, 0.13, 0.06, 0.45, STEEL, 0.0), (-0.05, -0.06, 0.60, -0.02, 0.06, 0.67, STEEL, 0.0),
                 (0.27, -0.06, 0.16, 0.30, 0.06, 0.23, STEEL, 0.0), (-0.32, -0.06, 0.38, -0.29, 0.06, 0.45, STEEL, 0.0)],
        # The figure, as unit shapes: a limb hangs from its pivot, the others stand on theirs.
        # The grey end of a limb is a hand or a shoe; the grey band on the torso a belt; the
        # dark on the head the eyes, at the front.
        'part-limb': [(-0.5, -0.5, -1.0, 0.5, 0.5, 0.0, WHITE, 0.2), (-0.52, -0.62, -1.0, 0.52, 0.52, -0.84, SHADE, 0.08)],
        'part-torso': [(-0.5, -0.5, 0.0, 0.5, 0.5, 1.0, WHITE, 0.14), (-0.51, -0.52, 0.0, 0.51, 0.52, 0.13, SHADE, 0.03)],
        'part-head': [(-0.5, -0.5, 0.0, 0.5, 0.5, 1.0, WHITE, 0.3, 2), (-0.30, -0.55, 0.46, -0.10, -0.47, 0.64, DARK), (0.10, -0.55, 0.46, 0.30, -0.47, 0.64, DARK)],
        'part-hair': [(-0.5, -0.5, 0.0, 0.5, 0.5, 1.0, WHITE, 0.3), (-0.5, 0.15, -1.7, 0.5, 0.5, 0.0, WHITE, 0.1)],
        # What people wear over the figure, in the figure's own measure: from the foot of the torso up, the front to -Y.
        # These are white and grey, tinted by the game as the body is: an apron, a tie, the skirt and collar of a
        # long coat, the bib and braces of overalls, a helmet and a peaked cap (both from the top of the head up).
        'wear-apron': [(-0.125, -0.094, -0.14, 0.125, -0.07, 0.13, WHITE, 0.008), (-0.08, -0.094, 0.12, 0.08, -0.07, 0.27, WHITE, 0.008), (-0.136, -0.081, 0.1, 0.136, 0.081, 0.13, SHADE, 0.006), (-0.05, -0.099, -0.03, 0.05, -0.092, 0.05, SHADE, 0.0), (-0.078, -0.085, 0.26, -0.052, 0.02, 0.308, SHADE, 0.004), (0.052, -0.085, 0.26, 0.078, 0.02, 0.308, SHADE, 0.004)],
        'wear-tie': [(-0.024, -0.097, 0.243, 0.024, -0.076, 0.282, WHITE, 0.006), (-0.03, -0.094, 0.07, 0.03, -0.076, 0.25, WHITE, 0.006), (-0.03, -0.095, 0.06, 0.03, -0.077, 0.085, SHADE, 0.004)],
        'wear-coat': [(-0.142, -0.087, -0.13, 0.142, 0.087, 0.03, WHITE, 0.02), (-0.008, -0.091, -0.13, 0.008, -0.078, 0.27, SHADE, 0.0), (-0.095, -0.086, 0.272, 0.095, 0.086, 0.312, WHITE, 0.01)],
        'wear-bib': [(-0.09, -0.094, 0.02, 0.09, -0.07, 0.22, WHITE, 0.008), (-0.045, -0.099, 0.09, 0.045, -0.092, 0.17, SHADE, 0.0), (-0.088, -0.086, 0.2, -0.054, 0.086, 0.312, WHITE, 0.006), (0.054, -0.086, 0.2, 0.088, 0.086, 0.312, WHITE, 0.006), (-0.09, 0.07, 0.02, 0.09, 0.094, 0.14, WHITE, 0.008), (-0.136, -0.081, 0.0, 0.136, 0.081, 0.04, SHADE, 0.006)],
        'hat-helmet': [(-0.108, -0.108, 0.0, 0.108, 0.108, 0.115, WHITE, 0.04, 2), (-0.125, -0.135, 0.0, 0.125, 0.17, 0.02, WHITE, 0.008), (-0.02, -0.1, 0.11, 0.02, 0.1, 0.135, SHADE, 0.008), (-0.045, -0.116, 0.03, 0.045, -0.1, 0.095, SHADE, 0.006)],
        'hat-cap': [(-0.103, -0.103, 0.0, 0.103, 0.103, 0.08, WHITE, 0.02), (-0.088, -0.2, 0.0, 0.088, -0.09, 0.018, SHADE, 0.006), (-0.106, -0.106, 0.0, 0.106, 0.106, 0.022, SHADE, 0.004)],
        # And these are in their own colours: an armoured vest, a firefighter's reflective bands, a medic's crosses,
        # a shirt collar, a name tag and a straw hat.
        'wear-vest': [(-0.142, -0.092, 0.05, 0.142, 0.092, 0.29, VEST, 0.02), (-0.11, -0.108, 0.07, -0.03, -0.09, 0.14, DARK, 0.006), (0.03, -0.108, 0.07, 0.11, -0.09, 0.14, DARK, 0.006), (-0.09, -0.097, 0.2, 0.09, -0.09, 0.245, PAPER, 0.0), (-0.09, 0.09, 0.2, 0.09, 0.097, 0.245, PAPER, 0.0), (-0.125, -0.085, 0.285, -0.06, 0.085, 0.312, VEST, 0.006), (0.06, -0.085, 0.285, 0.125, 0.085, 0.312, VEST, 0.006)],
        'wear-bands': [(-0.146, -0.091, 0.14, 0.146, 0.091, 0.185, GOLD, 0.0), (-0.148, -0.093, 0.155, 0.148, 0.093, 0.17, WARD, 0.0), (-0.146, -0.091, -0.11, 0.146, 0.091, -0.07, GOLD, 0.0), (-0.148, -0.093, -0.098, 0.148, 0.093, -0.082, WARD, 0.0)],
        'wear-cross': [(0.048, -0.084, 0.17, 0.072, -0.076, 0.25, RED, 0.0), (0.02, -0.084, 0.198, 0.1, -0.076, 0.222, RED, 0.0), (-0.022, 0.076, 0.09, 0.022, 0.092, 0.26, RED, 0.0), (-0.075, 0.076, 0.155, 0.075, 0.092, 0.2, RED, 0.0)],
        'wear-collar': [(-0.078, -0.094, 0.255, -0.012, -0.07, 0.302, PAPER, 0.008), (0.012, -0.094, 0.255, 0.078, -0.07, 0.302, PAPER, 0.008)],
        'wear-tag': [(0.035, -0.085, 0.17, 0.105, -0.076, 0.212, PAPER, 0.0), (0.045, -0.087, 0.196, 0.095, -0.085, 0.204, DARK, 0.0)],
        'hat-straw': [(-0.165, -0.165, 0.04, 0.165, 0.165, 0.056, STRAW, 0.008), (-0.19, -0.11, 0.04, 0.19, 0.11, 0.056, STRAW, 0.008), (-0.11, -0.19, 0.04, 0.11, 0.19, 0.056, STRAW, 0.008), (-0.103, -0.103, 0.0, 0.103, 0.103, 0.12, STRAW, 0.03), (-0.106, -0.106, 0.056, 0.106, 0.106, 0.078, WOOD, 0.004)],
    }
    return out


def linear(hex_colour):
    """'#rrggbb' (sRGB) as the linear RGBA a colour attribute holds."""
    def channel(i):
        c = int(hex_colour[i:i + 2], 16) / 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (channel(1), channel(3), channel(5), 1.0)


def make(name, boxes):
    """A model from its boxes, each (x0, y0, z0, x1, y1, z1, colour[, bevel[, segments]])."""
    bm = bmesh.new()
    colours = []
    for index, (x0, y0, z0, x1, y1, z1, colour, *rest) in enumerate(boxes):
        v = [bm.verts.new((x, y, z)) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
        faces = [bm.faces.new((v[a], v[b], v[c], v[d]))
                 for a, b, c, d in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5))]
        # The colour rides on the faces as a material index, which the bevel's new faces inherit.
        for face in faces:
            face.material_index = index
        colours.append(linear(colour))
        width = min(rest[0] if rest else BEVEL, min(x1 - x0, y1 - y0, z1 - z0) / 5 if not rest else rest[0])
        edges = {edge for face in faces for edge in face.edges}
        if width > 0:
            bmesh.ops.bevel(bm, geom=list(edges), offset=width, segments=rest[1] if len(rest) > 1 else 1, affect='EDGES', profile=0.5)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    attribute = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    for polygon in mesh.polygons:
        for loop in polygon.loop_indices:
            attribute.data[loop].color = colours[polygon.material_index]
    return bpy.data.objects.new(name, mesh)


def write_glb(obj, path):
    """The mesh as a .glb: flat triangles with a position, a normal and a colour a corner.

    ponytail: written by hand because this Blender's glTF add-on needs numpy, which the
    system Python lacks; with numpy installed, bpy.ops.export_scene.gltf does the same.
    """
    mesh = obj.data
    mesh.calc_loop_triangles()
    colour = mesh.color_attributes['Color'].data
    yup = lambda v: (v[0], v[2], -v[1])  # Blender's Z up to glTF's Y up
    positions, normals, colours = [], [], []
    for triangle in mesh.loop_triangles:
        for loop, vertex in zip(triangle.loops, triangle.vertices):
            positions.append(yup(mesh.vertices[vertex].co))
            normals.append(yup(triangle.normal))
            colours.append(tuple(colour[loop].color))
    count = len(positions)
    chunks = [b''.join(struct.pack('<%df' % len(row), *row) for row in rows) for rows in (positions, normals, colours)]
    views, offset = [], 0
    for chunk in chunks:
        views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(chunk), 'target': 34962})
        offset += len(chunk)
    axis = lambda i: [p[i] for p in positions]
    document = {
        'asset': {'version': '2.0', 'generator': 'outbreak make_assets.py'},
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': obj.name}],
        'meshes': [{'name': obj.name, 'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'COLOR_0': 2}}]}],
        'buffers': [{'byteLength': offset}], 'bufferViews': views,
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': count, 'type': 'VEC3',
             'min': [min(axis(i)) for i in range(3)], 'max': [max(axis(i)) for i in range(3)]},
            {'bufferView': 1, 'componentType': 5126, 'count': count, 'type': 'VEC3'},
            {'bufferView': 2, 'componentType': 5126, 'count': count, 'type': 'VEC4'},
        ],
    }
    text = json.dumps(document, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    binary = b''.join(chunks)
    with open(path, 'wb') as out:
        out.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(text) + 8 + len(binary)))
        out.write(struct.pack('<I4s', len(text), b'JSON') + text)
        out.write(struct.pack('<I4s', len(binary), b'BIN\0') + binary)


def fresh_scene():
    old = bpy.data.scenes.get(SCENE)
    if old:
        for obj in list(old.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.scenes.remove(old)
    return bpy.data.scenes.new(SCENE)


def sheet(scene, count):
    """One picture of every prop from the game's angle, to check them by eye."""
    width = count * SPACING
    camera = bpy.data.objects.new('SheetCamera', bpy.data.cameras.new('SheetCamera'))
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = width * 0.8
    camera.location = (width / 2 - SPACING / 2 + 10, -10, 10 + 0.5)
    camera.rotation_euler = (0.9553166, 0, 0.7853982)  # the isometric pitch and a quarter-eighth yaw
    scene.collection.objects.link(camera)
    scene.camera = camera
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'
    scene.display.shading.color_type = 'VERTEX'
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 700
    scene.render.filepath = SHEET
    bpy.ops.render.render(write_still=True, scene=scene.name)


LOW_POLY = ('tree', 'bench', 'scarecrow', 'street-lamp')
LOW_SUFFIX = '-low'


def run():
    os.makedirs(OUT, exist_ok=True)
    scene = fresh_scene()
    report = {}
    objects = []
    models = variants()
    # The plain shapes of what stands out of doors, for a slow machine: the same boxes with no bevel, a dozen triangles each.
    for name in LOW_POLY:
        models[name + LOW_SUFFIX] = [box[:7] + (0.0,) for box in models[name]]
    for i, (name, boxes) in enumerate(models.items()):
        obj = make(name, boxes)
        scene.collection.objects.link(obj)
        objects.append(obj)
        write_glb(obj, os.path.join(OUT, name + '.glb'))
        obj.data.calc_loop_triangles()
        report[name] = len(obj.data.loop_triangles)
    for i, obj in enumerate(objects):
        obj.location.x = i * SPACING
    sheet(scene, len(objects))
    return report


result = run()
