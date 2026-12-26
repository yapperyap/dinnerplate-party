const {test}=require('node:test');const assert=require('node:assert/strict');const {GRADE_DEFAULT,parseCube,applyGradePixels,validateGrade}=require('../site-overlay/video-grade.js');
test('identity LUT interpolates intermediate values and preserves alpha',()=>{
 const lut=parseCube('TITLE "identity"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1\n');
 const pix=new Uint8ClampedArray([123,76,200,255,255,0,0,0]);applyGradePixels(pix,{...GRADE_DEFAULT,lut});assert.deepEqual([...pix],[123,76,200,255,255,0,0,0]);
});
test('grade applies lift, gamma, gain, temperature while neutral is unchanged',()=>{
 const pix=new Uint8ClampedArray([100,100,100,255]);applyGradePixels(pix,GRADE_DEFAULT);assert.deepEqual([...pix],[100,100,100,255]);
 applyGradePixels(pix,{...GRADE_DEFAULT,gain:1.2,temperature:.5});assert.ok(pix[0]>pix[1]&&pix[1]>pix[2]&&pix[1]>100);
});
test('malformed, oversized and invalid LUT/ranges are rejected',()=>{
 assert.throws(()=>parseCube('LUT_3D_SIZE 100\n0 0 0'));assert.throws(()=>parseCube('LUT_3D_SIZE 2\n0 0 0'));assert.throws(()=>validateGrade({...GRADE_DEFAULT,gamma:0}));
});
