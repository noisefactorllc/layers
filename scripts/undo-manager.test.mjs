import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UndoManager, snapshotsEqual, layersEqual } from '../public/js/utils/undo-manager.js'
import { createLayer, createEffectLayer } from '../public/js/layers/layer-model.js'

test('layersEqual accurately compares real layer models and catches transform/mask/param differences', () => {
    const baseLayer = createLayer({
        id: 'layer-1',
        name: 'Layer 1',
        sourceType: 'effect',
        effectId: 'synth/gradient',
        opacity: 80,
        blendMode: 'mix',
        offsetX: 10,
        offsetY: 20,
        scaleX: 1.5,
        scaleY: 1.5,
        rotation: 45,
        flipH: false,
        flipV: false,
        maskEnabled: true,
        maskVisible: false,
        effectParams: { type: 'radial', angle: 0 },
    })

    const identicalLayer = {
        ...baseLayer,
        effectParams: { ...baseLayer.effectParams },
    }

    assert.equal(layersEqual([baseLayer], [identicalLayer]), true)

    // Moving layer must not be equal
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, offsetX: 15 }]), false)
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, offsetY: 25 }]), false)

    // Scaling layer must not be equal
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, scaleX: 2.0 }]), false)
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, scaleY: 2.0 }]), false)

    // Rotating layer must not be equal
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, rotation: 90 }]), false)

    // Flipping layer must not be equal
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, flipH: true }]), false)
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, flipV: true }]), false)

    // Mask toggles must not be equal
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, maskEnabled: false }]), false)
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, maskVisible: true }]), false)

    // Opacity and blend mode must not be equal
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, opacity: 50 }]), false)
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, blendMode: 'multiply' }]), false)

    // Effect params change must not be equal
    assert.equal(layersEqual([baseLayer], [{ ...baseLayer, effectParams: { type: 'linear', angle: 0 } }]), false)

    // Array length mismatch
    assert.equal(layersEqual([baseLayer], []), false)
})

test('snapshotsEqual compares canvas size, mediaCanvases, and layer configurations', () => {
    const layer = createEffectLayer('synth/gradient', 'Gradient', { angle: 0 })
    const snapA = {
        canvasWidth: 800,
        canvasHeight: 600,
        layers: [layer]
    }
    const snapB = {
        canvasWidth: 800,
        canvasHeight: 600,
        layers: [{ ...layer, effectParams: { ...layer.effectParams } }]
    }
    const snapDiffSize = {
        canvasWidth: 1024,
        canvasHeight: 768,
        layers: [layer]
    }
    const snapDiffOpacity = {
        canvasWidth: 800,
        canvasHeight: 600,
        layers: [{ ...layer, opacity: 50 }]
    }

    assert.equal(snapshotsEqual(snapA, snapB), true)
    assert.equal(snapshotsEqual(snapA, snapDiffSize), false)
    assert.equal(snapshotsEqual(snapA, snapDiffOpacity), false)
})

test('UndoManager skips pushing identical snapshots to prevent no-op history bloat', () => {
    const undo = new UndoManager(10)
    const initialLayer = createLayer({ id: '1', sourceType: 'effect', opacity: 100 })
    const initial = {
        canvasWidth: 800,
        canvasHeight: 600,
        layers: [initialLayer]
    }
    const second = {
        canvasWidth: 800,
        canvasHeight: 600,
        layers: [{ ...initialLayer, opacity: 75 }]
    }
    const duplicateOfSecond = {
        canvasWidth: 800,
        canvasHeight: 600,
        layers: [{ ...initialLayer, opacity: 75 }]
    }

    assert.equal(undo.pushState(initial), true)
    assert.equal(undo.canUndo(), false) // Initial state is root, index = 0
    assert.equal(undo.pushState(second), true)
    assert.equal(undo.canUndo(), true)

    // Pushing identical state should be deduplicated
    assert.equal(undo.pushState(duplicateOfSecond), false)
    assert.equal(undo.canUndo(), true)

    // Undo should go straight back to initial state
    const restored = undo.undo()
    assert.equal(restored.layers[0].opacity, 100)
    assert.equal(undo.canUndo(), false)
    assert.equal(undo.canRedo(), true)

    // Redo should return to second state
    const redone = undo.redo()
    assert.equal(redone.layers[0].opacity, 75)
    assert.equal(undo.canRedo(), false)
})

test('UndoManager discards the oldest states at the history limit', () => {
    const undo = new UndoManager(3)
    const states = [10, 20, 30, 40].map(opacity => ({
        canvasWidth: 8, canvasHeight: 8,
        layers: [createLayer({ id: 'limit-layer', sourceType: 'effect', opacity })],
    }))
    for (const state of states) assert.equal(undo.pushState(state), true)
    assert.equal(undo.current, states[3])
    assert.equal(undo.undo(), states[2])
    assert.equal(undo.undo(), states[1])
    assert.equal(undo.undo(), null)
    assert.equal(undo.redo(), states[2])
})

test('UndoManager retains an oversized current document without an undo step', () => {
    const undo = new UndoManager(50, 1024)
    const initial = { canvasWidth: 8, canvasHeight: 8, layers: [createLayer({ id: 'small', sourceType: 'effect' })] }
    const large = { canvasWidth: 64, canvasHeight: 64, layers: [createLayer({ id: 'large', sourceType: 'effect' })], mediaCanvases: new Map([['image', new Uint8Array(4096)]]) }
    undo.pushState(initial)
    undo.pushState(large)
    assert.equal(undo.current, large)
    assert.ok(undo.retainedBytes >= 4096)
    assert.equal(undo.canUndo(), false)
    assert.equal(undo.undo(), null)
    assert.equal(undo.canRedo(), false)
    undo.clear()
    assert.equal(undo.current, null)
    assert.equal(undo.retainedBytes, 0)
})
