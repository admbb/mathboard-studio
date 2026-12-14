const {normalize:n}=require('./normalize.cjs'),assert=require('node:assert/strict'),katex=require('katex')
const r=String.raw
const cases=[
 [r`\frac{a}{b}`,r`\dfrac{a}{b}`],
 [r`\frac{-a}{b}`,r`-\dfrac{a}{b}`],
 [r`\frac{-a+b}{c}`,r`\dfrac{-a+b}{c}`],
 [r`\frac{-a}{b}^2`,r`\dfrac{-a}{b}^2`],
 [r`2\frac{1}{3}`,r`2\mkern 2mu\dfrac{1}{3}`],
 [r`x^2\frac{1}{3}`,r`x^2\dfrac{1}{3}`],
 [r`2\frac{3}{2}`,r`2\dfrac{3}{2}`],
 [r`2\cdot\frac{1}{3}`,r`2\cdot\dfrac{1}{3}`],
 ['sin(x)',r`\sin(x)`],['asin(x)','asin(x)'],
 [r`\text{sin(x)}`,r`\text{sin(x)}`],
 ['15 cm^2',r`15\,\text{cm}^2`],['2m','2m'],['2 m',r`2\,\text{m}`],
 [r`(\frac{a}{b})`,r`\left(\,\dfrac{a}{b}\,\right)`],
 ['3(x-2)=12\nx-2=4\nx=6',r`\begin{aligned}
3(x-2)&=12 \\
x-2&=4 \\
x&=6
\end{aligned}`]]
for(const [a,b] of cases){assert.equal(n(a),b);assert.equal(n(b),b);katex.renderToString(b,{throwOnError:true})}
console.log(cases.length,'passed')
